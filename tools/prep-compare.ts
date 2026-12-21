/*
 * Compare two prep output folders (e.g. Python prep_bundle.py vs the TypeScript port).
 * Usage: tsx tools/prep-compare.ts <reference_dir> <candidate_dir>
 *
 * JSON is compared by value (key order and float formatting such as 1e-05 vs 0.00001 are ignored) and numbers
 * must agree to 1e-9 relative. The IDW dose (plan_grid.dose, float32, and the points.bin dose byte) is compared
 * at 1e-5, and a cell or point may differ beyond that only where two readings tie for the 8th-nearest place:
 * numpy's argpartition leaves that choice unspecified, so the reference itself could go either way. Every such
 * difference is checked for a real tie, and counted. GA georeference values may differ by one unit in their last
 * decimal (the drawing has an exact scale, so items land on x.xxx5 ties). Everything else must match exactly.
 */
import * as fs from "node:fs";
import * as path from "node:path";

const K = 8;
const MAX_DIFFS = 50;
/** GA georeference values sit on exact x.xxx5 ties (the drawing has an exact scale); fit noise decides the last digit. */
const GA_PATH = /\.georef\.|\.ga_offset_m$/;
let gaTies = 0;

/** a and b differ by exactly one unit in the 3rd, 4th or 5th decimal: both are roundings of a value on the tie. */
const lastDigitTie = (a: number, b: number) => [3, 4, 5].some((d) => Math.abs(Math.abs(a - b) - 10 ** -d) < 1e-12);

export interface CompareReport {
  folders: string[];
  differences: string[];
  /** Dose-field cells / points.bin points that differ because of a verified k-th place tie, per folder. */
  tieCells: Record<string, number>;
  tiePoints: Record<string, number>;
  /** GA georeference values (x_min, offset_m, ...) one unit apart in the last decimal, all folders. */
  gaRoundingTies: number;
}

function cmpValue(a: unknown, b: unknown, where: string, out: string[], skip?: (where: string) => boolean): void {
  if (out.length >= MAX_DIFFS || skip?.(where)) return;
  if (typeof a === "number" && typeof b === "number") {
    if (Number.isNaN(a) && Number.isNaN(b)) return;
    if (a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a))) return;
    if (GA_PATH.test(where) && lastDigitTie(a, b)) { gaTies++; return; }
    out.push(`${where}: ${a} != ${b}`);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) { out.push(`${where}: length ${a.length} != ${b.length}`); return; }
    a.forEach((v, i) => cmpValue(v, b[i], `${where}[${i}]`, out, skip));
    return;
  }
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
    if (ka.join("\0") !== kb.join("\0")) {
      out.push(`${where}: keys differ (${ka.filter((k) => !kb.includes(k)).join(",")} | ${kb.filter((k) => !ka.includes(k)).join(",")})`);
      return;
    }
    for (const k of ka) cmpValue((a as any)[k], (b as any)[k], `${where}.${k}`, out, skip);
    return;
  }
  if (a !== b) out.push(`${where}: ${JSON.stringify(a)?.slice(0, 80)} != ${JSON.stringify(b)?.slice(0, 80)}`);
}

/** True when the K-th and (K+1)-th nearest readings to (x, y) are equally far. */
function kthTie(x: number, y: number, readings: { x: number; y: number }[]): boolean {
  if (readings.length <= K) return false;
  const d = readings.map((r) => (x - r.x) ** 2 + (y - r.y) ** 2).sort((p, q) => p - q);
  return d[K - 1] === d[K];
}

function listFiles(dir: string, rel = ""): string[] {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(dir, path.join(rel, e.name)) : [path.join(rel, e.name)]).sort();
}

const readJson = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));

export function comparePrep(refDir: string, candDir: string): CompareReport {
  gaTies = 0;
  const differences: string[] = [];
  const tieCells: Record<string, number> = {}, tiePoints: Record<string, number> = {};
  const tagDirs = (d: string) => fs.readdirSync(d).filter((x) => /^v\d+(_agg)?$/.test(x)).sort();
  const folders = tagDirs(refDir), candFolders = tagDirs(candDir);
  if (folders.join() !== candFolders.join()) differences.push(`folders: ${folders.join(",")} != ${candFolders.join(",")}`);
  for (const f of folders.filter((x) => candFolders.includes(x))) {
    const a = path.join(refDir, f), b = path.join(candDir, f);
    const fa = listFiles(a), fb = listFiles(b);
    if (fa.join() !== fb.join()) differences.push(`${f}: files differ (${fa.filter((x) => !fb.includes(x)).join(",")} | ${fb.filter((x) => !fa.includes(x)).join(",")})`);
    const readings = readJson(path.join(a, "readings.json")) as { x: number; y: number }[];
    for (const file of fa.filter((x) => fb.includes(x))) {
      const pa = path.join(a, file), pb = path.join(b, file);
      if (file.endsWith(".json")) {
        const ja = readJson(pa), jb = readJson(pb);
        const where = `${f}/${file.replace(/\.json$/, "")}`;
        cmpValue(ja, jb, where, differences, (w) => w === `${where}.dose` && file === "plan_grid.json");
        if (file === "plan_grid.json" && Array.isArray(ja.dose) && Array.isArray(jb.dose) && ja.dose.length === jb.dose.length) {
          let ties = 0;
          ja.dose.forEach((v: number, i: number) => {
            if (Math.abs(v - jb.dose[i]) <= 1e-5 * Math.max(1, Math.abs(v))) return;
            const x = ja.origin[0] + ((i % ja.w) + 0.5) * ja.cell, y = ja.origin[1] + (Math.floor(i / ja.w) + 0.5) * ja.cell;
            if (kthTie(x, y, readings)) ties++;
            else if (differences.length < MAX_DIFFS) differences.push(`${where}.dose[${i}]: ${v} != ${jb.dose[i]} (no tie)`);
          });
          tieCells[f] = ties;
        }
      } else if (file === "points.bin") {
        const ba = fs.readFileSync(pa), bb = fs.readFileSync(pb);
        if (ba.length !== bb.length) { differences.push(`${f}/points.bin: ${ba.length} != ${bb.length} bytes`); continue; }
        let ties = 0;
        for (let i = 0; i < ba.length; i++) {
          if (ba[i] === bb[i]) continue;
          const rec = Math.floor(i / 16);
          if (i % 16 === 12 && kthTie(ba.readFloatLE(rec * 16), ba.readFloatLE(rec * 16 + 4), readings)) {
            ties++;
          } else {
            differences.push(`${f}/points.bin: byte ${i} (record ${rec}) ${ba[i]} != ${bb[i]}`);
            break;
          }
        }
        tiePoints[f] = ties;
      } else if (!fs.readFileSync(pa).equals(fs.readFileSync(pb))) {
        differences.push(`${f}/${file}: contents differ`);
      }
    }
  }
  return { folders, differences, tieCells, tiePoints, gaRoundingTies: gaTies };
}

if (require.main === module) {
  const [ref, cand] = process.argv.slice(2);
  if (!ref || !cand) {
    console.error("usage: tsx tools/prep-compare.ts <reference_dir> <candidate_dir>");
    process.exit(2);
  }
  const r = comparePrep(ref, cand);
  const sum = (o: Record<string, number>) => Object.values(o).reduce((s, n) => s + n, 0);
  console.log(`compared ${r.folders.length} folders`);
  console.log(`IDW tie differences (verified): ${sum(r.tieCells)} dose-field cells, ${sum(r.tiePoints)} point dose bytes`);
  console.log(`GA georeference values rounded the other way at a .xxx5 tie: ${r.gaRoundingTies}`);
  for (const d of r.differences) console.log(`DIFF ${d}`);
  console.log(r.differences.length ? `${r.differences.length} difference(s)` : "identical apart from verified ties");
  process.exit(r.differences.length ? 1 : 0);
}
