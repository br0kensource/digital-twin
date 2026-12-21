/*
 * Builds one immutable SnapshotDb per prep snapshot: <prep>/<tag>/ -> <out>/B12_<tag>.bim
 * (and <prep>/<tag>_agg/ -> <out>/B12_<tag>_agg.bim for aggregates through that snapshot).
 * Deterministic: existing .bim files are deleted and rebuilt; nothing is ever patched in place.
 * Needs IModelHost to be started by the caller.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { SnapshotDb } from "@itwin/core-backend";
import { Range3d } from "@itwin/core-geometry";
import { facilityLabel, POINTS_BLOB, TWIN_BLOB_NS, TWIN_JSON_NAMES, TWIN_NS } from "../../common/prepTypes";
import { insertSnapshot } from "./insert";
import { loadPrep } from "./prep";
import { createStructure } from "./structure";
import { insertDefaultView } from "./view";

export async function buildSnapshotBim(prepDir: string, outFile: string, schemaPath: string): Promise<Record<string, number>> {
  const p = loadPrep(prepDir);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  for (const f of [outFile, `${outFile}-journal`, `${outFile}-wal`, `${outFile}-shm`]) if (fs.existsSync(f)) fs.rmSync(f);

  const db = SnapshotDb.createEmpty(outFile, {
    rootSubject: { name: `${facilityLabel(p.meta, " ")} — ${p.meta.aggregate ? `aggregate through ${p.meta.tag}` : `snapshot ${p.meta.tag}`}`, description: p.meta.synthetic_notice },
  });
  try {
    await db.importSchemas([schemaPath]);
    const s = createStructure(db, p.meta.facility?.name ?? "Facility", facilityLabel(p.meta, " "));
    const { counts } = insertSnapshot(db, s, p);

    const range = Range3d.createNull();
    for (const r of p.rooms) range.extendXYZ(r.x_min, r.y_min, r.z_min), range.extendXYZ(r.x_max, r.y_max, r.z_max);
    range.expandInPlace(1.0);
    db.updateProjectExtents(range);
    insertDefaultView(db, s, range, p.meta.facility?.name ?? "Facility", facilityLabel(p.meta, " "));

    for (const name of TWIN_JSON_NAMES) db.saveFileProperty({ namespace: TWIN_NS, name }, p.jsonText[name]);
    db.saveFileProperty({ namespace: TWIN_BLOB_NS, name: POINTS_BLOB }, undefined, p.pointsBin);
    db.saveChanges(`${facilityLabel(p.meta, " ")} ${p.meta.aggregate ? "aggregate" : "snapshot"} ${p.meta.tag} built from prep`);
    return counts;
  } finally {
    db.close();
  }
}

/** Prep folders (v001, v001_agg, ...) in build order. */
export function prepTags(prepDir: string): string[] {
  return fs.readdirSync(prepDir).filter((d) => /^v\d+(_agg)?$/.test(d) && fs.statSync(path.join(prepDir, d)).isDirectory()).sort();
}

/** Build every prep folder into outDir. onBuilt is called after each .bim with its counts. */
export async function buildAllBims(
  prepDir: string, outDir: string, schemaPath: string,
  onBuilt?: (tag: string, file: string, counts: Record<string, number>, index: number, total: number) => void,
): Promise<string[]> {
  const tags = prepTags(prepDir);
  if (!tags.length) throw new Error(`no v* prep folders in ${prepDir}`);
  const files: string[] = [];
  for (const [i, tag] of tags.entries()) {
    const file = path.join(outDir, `B12_${tag}.bim`);
    const counts = await buildSnapshotBim(path.join(prepDir, tag), file, schemaPath);
    files.push(file);
    onBuilt?.(tag, file, counts, i, tags.length);
  }
  return files;
}
