/*
 * Builds one immutable SnapshotDb per prep snapshot: prep/<tag>/ -> imodels/B12_<tag>.bim
 * (and prep/<tag>_agg/ -> imodels/B12_<tag>_agg.bim for aggregates through that snapshot)
 * Usage: tsx tools/build-imodel.ts --prep prep --out imodels [--schema schemas/DecomTwin.ecschema.xml]
 * Deterministic: existing .bim files are deleted and rebuilt; nothing is ever patched in place.
 */
import fs from "node:fs";
import path from "node:path";
import { IModelHost, SnapshotDb } from "@itwin/core-backend";
import { Range3d } from "@itwin/core-geometry";
import { facilityLabel, POINTS_BLOB, TWIN_BLOB_NS, TWIN_JSON_NAMES, TWIN_NS } from "../src/common/prepTypes";
import { insertSnapshot } from "./imodel/insert";
import { loadPrep } from "./imodel/prep";
import { createStructure } from "./imodel/structure";
import { insertDefaultView } from "./imodel/view";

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

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main() {
  const prep = path.resolve(arg("prep", "prep"));
  const out = path.resolve(arg("out", "imodels"));
  const schema = path.resolve(arg("schema", path.join(__dirname, "..", "schemas", "DecomTwin.ecschema.xml")));
  const tags = fs.readdirSync(prep).filter((d) => /^v\d+(_agg)?$/.test(d) && fs.statSync(path.join(prep, d)).isDirectory()).sort();
  if (!tags.length) throw new Error(`no prep/v* folders in ${prep} — run npm run prep first`);
  await IModelHost.startup({ cacheDir: path.join(__dirname, "..", ".cache", "imodelhost") });
  try {
    for (const tag of tags) {
      const file = path.join(out, `B12_${tag}.bim`);
      const counts = await buildSnapshotBim(path.join(prep, tag), file, schema);
      console.log(`${path.relative(process.cwd(), file)}: ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(", ")}`);
    }
  } finally {
    await IModelHost.shutdown();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
