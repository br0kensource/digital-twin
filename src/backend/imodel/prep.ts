import * as fs from "node:fs";
import * as path from "node:path";
import { TWIN_JSON_NAMES, type TwinJsonMap, type TwinJsonName } from "../../common/prepTypes";

export type PrepSnapshot = TwinJsonMap & {
  dir: string;
  /** Raw JSON text of every prep file, stored verbatim as .bim file properties. */
  jsonText: Record<TwinJsonName, string>;
  pointsBin: Uint8Array;
  /** Read a file relative to the prep folder (e.g. photos/<id>-rgb.jpg). */
  readFile(rel: string): Uint8Array;
};

export function loadPrep(dir: string): PrepSnapshot {
  const jsonText = {} as Record<TwinJsonName, string>;
  const parsed = {} as Record<string, unknown>;
  for (const name of TWIN_JSON_NAMES) {
    const f = path.join(dir, `${name}.json`);
    if (!fs.existsSync(f)) throw new Error(`prep file missing: ${f}`);
    jsonText[name] = fs.readFileSync(f, "utf8");
    parsed[name] = JSON.parse(jsonText[name]);
  }
  return {
    ...(parsed as unknown as TwinJsonMap),
    dir,
    jsonText,
    pointsBin: new Uint8Array(fs.readFileSync(path.join(dir, "points.bin"))),
    readFile: (rel) => new Uint8Array(fs.readFileSync(path.join(dir, rel))),
  };
}
