import { QueryBinder } from "@itwin/core-common";
import type { IModelConnection } from "@itwin/core-frontend";
import { POINTS_BLOB, TWIN_JSON_NAMES } from "../../common/prepTypes";
import { parsePlanGrid } from "./lib/planGrid";
import { decodePoints } from "./lib/points";
import { ID_QUERIES } from "./lib/queries";
import type { TwinData, TwinIdMap, TwinKind } from "./storeState";
import { twinIpc } from "./TwinStore";

/** Load every prep JSON file stored in the .bim's file properties. */
export async function loadTwinData(iModel: IModelConnection): Promise<TwinData> {
  const entries = await Promise.all(TWIN_JSON_NAMES.map(async (name) => {
    const text = await twinIpc.getTwinJson(iModel.key, name);
    return [name, text ? JSON.parse(text) : null] as const;
  }));
  const data = Object.fromEntries(entries) as unknown as TwinData;
  data.planGrid = parsePlanGrid(data.plan_grid);
  const pts = await twinIpc.getTwinBlob(iModel.key, POINTS_BLOB);
  if (pts) data.points = decodePoints(pts);
  return data;
}

export async function queryRows(iModel: IModelConnection, sql: string, params: unknown[] = []): Promise<any[][]> {
  const rows: any[][] = [];
  const binder = params.length ? QueryBinder.from(params as any[]) : undefined;
  for await (const row of iModel.createQueryReader(sql, binder)) rows.push(row.toArray());
  return rows;
}

/** twin id <-> element id <-> kind for every DecomTwin object. */
export async function loadIdMap(iModel: IModelConnection): Promise<TwinIdMap> {
  const m: TwinIdMap = { byTwin: new Map(), twinOf: new Map(), kindOf: new Map() };
  for (const [kind, sql] of Object.entries(ID_QUERIES) as [TwinKind, string][]) {
    for (const [id, twin] of await queryRows(iModel, sql)) {
      m.kindOf.set(id, kind);
      if (twin) {
        m.twinOf.set(id, twin);
        m.byTwin.set(twin, id);
      }
    }
  }
  return m;
}
