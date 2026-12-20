import fs from "node:fs";
import path from "node:path";
import { IModelHost, SnapshotDb } from "@itwin/core-backend";
import { QueryBinder, QueryRowFormat } from "@itwin/core-common";
import { appRoot } from "./fixtures";

let started: Promise<void> | undefined;
const open = new Map<string, SnapshotDb>();

export async function openBim(tag: string): Promise<SnapshotDb> {
  started ??= IModelHost.startup({ cacheDir: path.join(appRoot, ".cache", "imodelhost") });
  await started;
  const f = path.join(appRoot, "imodels", `B12_${tag}.bim`);
  if (!fs.existsSync(f)) throw new Error(`${f} missing — run \`npm run build:imodels -- --prep prep --out imodels\``);
  let db = open.get(tag);
  if (!db || !db.isOpen) {
    db = SnapshotDb.openFile(f);
    open.set(tag, db);
  }
  return db;
}

/** Run ECSQL; positional params are bound in order (ids as Id64 strings). */
export async function ecsql(db: SnapshotDb, sql: string, ...params: unknown[]): Promise<any[][]> {
  const binder = params.length ? QueryBinder.from(params as any[]) : undefined;
  const rows: any[][] = [];
  for await (const row of db.createQueryReader(sql, binder, { rowFormat: QueryRowFormat.UseECSqlPropertyIndexes }))
    rows.push(row.toArray());
  return rows;
}

export function closeAll(): void {
  for (const db of open.values()) if (db.isOpen) db.close();
  open.clear();
}
