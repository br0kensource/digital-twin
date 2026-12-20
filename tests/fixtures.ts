import fs from "node:fs";
import path from "node:path";
import type { TwinJsonName } from "../src/common/prepTypes";

export const appRoot = path.resolve(__dirname, "..");
export const prepDir = path.join(appRoot, "prep");
/** Folder holding example_1/, example_2/ (synth-facility bundles). Override with B12_EXAMPLES_DIR. */
export const examplesDir = path.resolve(process.env.B12_EXAMPLES_DIR ?? path.join(appRoot, "..", "examples"));
export const bundleDir = path.join(examplesDir, "example_1");

/** Read prep/<tag>/<name>.json (run `npm run prep` first). */
export function prepJson<T = any>(tag: string, name: TwinJsonName): T {
  const f = path.join(prepDir, tag, `${name}.json`);
  if (!fs.existsSync(f)) throw new Error(`${f} missing — run \`npm run prep\` first`);
  return JSON.parse(fs.readFileSync(f, "utf8")) as T;
}
