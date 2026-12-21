#!/usr/bin/env node
// One command from a survey bundle to iModels.
//   npm run twin:build -- [--bundle <dir>] [--out <dir>] [--name <facility>]
//   --bundle  data folder in synth-facility format (default ../examples/example_1, the B12 data)
//   --out     writes <out>/prep and <out>/imodels (default: this app's prep/ and imodels/)
//   --name    facility display name (default "B12" for the default bundle, else the bundle folder name)
// Snapshots and aggregates from a previous build (prep/v*/, B12_v*.bim and their sidecar files) are removed first,
// so switching to a bundle with fewer snapshots never leaves stale ones behind.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const defaultBundle = path.join(root, "..", "examples", "example_1");
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith("--")) { console.error(`--${name} needs a value`); process.exit(2); }
  return v;
};
const bundle = path.resolve(arg("bundle") ?? defaultBundle);
const out = arg("out") ? path.resolve(arg("out")) : undefined;
const prepDir = out ? path.join(out, "prep") : path.join(root, "prep");
const imodelsDir = out ? path.join(out, "imodels") : path.join(root, "imodels");
const name = arg("name") ?? (bundle === path.resolve(defaultBundle) ? "B12" : path.basename(bundle));

for (const f of ["dataset.json", "snapshots"]) {
  if (!fs.existsSync(path.join(bundle, f))) { console.error(`${bundle} is not a survey bundle: ${f} missing`); process.exit(2); }
}

// Reset: only generated snapshot outputs are removed (prep/ also holds the reference prep_bundle.py and its tests).
const clean = (dir, re) => {
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) if (re.test(f)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
};
clean(prepDir, /^v\d+(_agg)?$/);
clean(imodelsDir, /^B12_v\d+(_agg)?\.bim(-.*|\..*)?$/);

const run = (cmd, args) => {
  console.log(`> ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
const tsx = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
run(process.execPath, [tsx, "tools/prep.ts", bundle, prepDir, "--name", name]);   // TypeScript prep (no Python needed)
run(process.execPath, [tsx, "tools/build-imodel.ts", "--prep", prepDir, "--out", imodelsDir]);
console.log(`\nbuilt "${name}" from ${bundle}\n  open with: B12_BUNDLE_DIR=${bundle} B12_IMODELS_DIR=${imodelsDir} npm run electron`);
