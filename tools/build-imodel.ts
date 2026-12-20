/*
 * Builds one immutable SnapshotDb per prep snapshot: prep/<tag>/ -> imodels/B12_<tag>.bim
 * (and prep/<tag>_agg/ -> imodels/B12_<tag>_agg.bim). The builder itself lives in src/backend/imodel/
 * so the app can run it too (File → Open data folder).
 * Usage: tsx tools/build-imodel.ts --prep prep --out imodels [--schema schemas/DecomTwin.ecschema.xml]
 */
import * as path from "node:path";
import { IModelHost } from "@itwin/core-backend";
import { buildAllBims } from "../src/backend/imodel/build";

export { buildSnapshotBim } from "../src/backend/imodel/build";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main() {
  const prep = path.resolve(arg("prep", "prep"));
  const out = path.resolve(arg("out", "imodels"));
  const schema = path.resolve(arg("schema", path.join(__dirname, "..", "schemas", "DecomTwin.ecschema.xml")));
  await IModelHost.startup({ cacheDir: path.join(__dirname, "..", ".cache", "imodelhost") });
  try {
    await buildAllBims(prep, out, schema, (_tag, file, counts) => {
      console.log(`${path.relative(process.cwd(), file)}: ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(", ")}`);
    });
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
