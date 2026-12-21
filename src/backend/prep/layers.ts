/* eslint-disable @typescript-eslint/naming-convention -- field names are the prep JSON format (snake_case, shared with prep_bundle.py) */
/* Per-snapshot layers: readings, plan grid (doors, walkable cells, dose field), samples, photos,
 * documents (with the georeferenced GA drawing), diffs and coverage rows. Port of prep_bundle.py. */
import * as fs from "node:fs";
import * as path from "node:path";
import type { Door, PrepAir, PrepPhoto, PrepReading, PrepSwab } from "../../common/prepTypes";
import { type CsvRow, isFile, readCsv, readJson, readNpy, readPly } from "./io";
import { arange, fnum, fopt, iopt, npRound, pyFloat, pyRound } from "./numeric";
import { asColumnType, idw, type Points } from "./points";

const str = (v: string | null | undefined) => v ?? "";
const orNull = (v: string | null | undefined) => (v ? v : null);
const num = (v: string | null | undefined) => pyFloat(v) ?? NaN;
/** fnum where the prep types say number: a missing value stays null in the JSON, exactly as Python writes None. */
const fx = (v: string | null | undefined, nd = 3) => fnum(v, nd) as number;

export function buildReadings(snap: string, roomCode: Map<string, string>, assetCode: Map<string, string>): PrepReading[] {
  return readCsv(path.join(snap, "dose_readings.csv")).map((r) => ({
    id: str(r.reading_id), t: fx(r.t, 1), ts: str(r.timestamp),
    x: fx(r.x), y: fx(r.y), z: fx(r.z),
    h: fx(r.detector_height_m, 3), instrument: str(r.instrument_id),
    v: num(r.value_uSvh), u: fx(r.u_k1_uSvh, 4),
    room: orNull(r.room_id), asset: orNull(r.nearest_asset_id),
    room_code: roomCode.get(str(r.room_id)) ?? null, asset_code: assetCode.get(str(r.nearest_asset_id)) ?? null,
    flags: orNull(r.flags), dwell: r.dwell === "True",
    nuc: orNull(r.nuclides_identified), conf: orNull(r.id_confidence),
  }));
}

// ---------------------------------------------------------------- plan grid
export interface PlanGrid {
  origin: [number, number];
  cell: number;
  w: number;
  h: number;
  codes: Record<string, string>;
  plan: number[];
  dose_covered: number[];
  walk: number[];
  doors: Door[];
  owner?: number[];
  dose?: number[];
  near_m?: number[];
}

export function buildPlan(snap: string, pts: Points, rooms: CsvRow[]): PlanGrid {
  const meta = readJson(path.join(snap, "coverage", "plan_L0.json"));
  const g = readNpy(path.join(snap, "coverage", "plan_L0.npy"));
  const [H, W] = g.shape;
  const plan = Uint8Array.from(g.fields.plan);
  const dcov = Uint8Array.from(g.fields.dose_covered, (v) => (v ? 1 : 0));
  const [ox, oy] = meta.origin as [number, number];
  const cs = meta.cell_size_m as number;
  const doors = detectDoors(pts, rooms);
  const walk = walkGrid(plan, W, H, doors, ox, oy, cs);
  return {
    origin: [ox, oy], cell: cs, w: W, h: H, codes: meta.codes,
    plan: Array.from(plan), dose_covered: Array.from(dcov), walk: Array.from(walk), doors,
  };
}

/** np.histogram(coord, edges) with explicit edges: [e_i, e_i+1), the last bin closed. */
function histogram(coord: number[], edges: Float64Array): number[] {
  const c = new Array<number>(Math.max(0, edges.length - 1)).fill(0);
  if (!c.length) return c;
  const lo = edges[0], hi = edges[edges.length - 1];
  for (const v of coord) {
    if (!(v >= lo && v <= hi)) continue;
    let a = 0, b = edges.length - 1;   // largest i with edges[i] <= v
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (edges[m] <= v) a = m;
      else b = m;
    }
    c[Math.min(a, c.length - 1)]++;
  }
  return c;
}

/** Door openings: gaps in LiDAR wall points along shared room boundaries. */
export function detectDoors(pts: Points, rooms: CsvRow[]): Door[] {
  const f = (a: typeof pts.x, v: number) => asColumnType(a, v);
  const wx: number[] = [], wy: number[] = [];
  const z03 = f(pts.z, 0.3), z18 = f(pts.z, 1.8);
  for (let i = 0; i < pts.n; i++) {
    if (pts.cls[i] === 2 && pts.z[i] > z03 && pts.z[i] < z18) { wx.push(pts.x[i]); wy.push(pts.y[i]); }
  }
  const R = rooms.map((r) => ({ r, x0: num(r.x_min), y0: num(r.y_min), x1: num(r.x_max), y1: num(r.y_max) }));
  const doors: Door[] = [];
  for (let i = 0; i < R.length; i++) {
    for (let j = i + 1; j < R.length; j++) {
      const a = R[i], b = R[j];
      const cases: [number, number, "x" | "y"][] = [[a.y1, b.y0, "y"], [b.y1, a.y0, "y"], [a.x1, b.x0, "x"], [b.x1, a.x0, "x"]];
      for (const [lo, hi, axis] of cases) {
        const gap = hi - lo;
        if (!(gap > 0 && gap < 0.8)) continue;
        let s0: number, s1: number;
        const coord: number[] = [];
        if (axis === "y") {
          s0 = Math.max(a.x0, b.x0); s1 = Math.min(a.x1, b.x1);
          const [ylo, yhi, xlo, xhi] = [f(pts.y, lo - 0.1), f(pts.y, hi + 0.1), f(pts.x, s0), f(pts.x, s1)];
          for (let k = 0; k < wx.length; k++) if (wy[k] > ylo && wy[k] < yhi && wx[k] > xlo && wx[k] < xhi) coord.push(wx[k]);
        } else {
          s0 = Math.max(a.y0, b.y0); s1 = Math.min(a.y1, b.y1);
          const [xlo, xhi, ylo, yhi] = [f(pts.x, lo - 0.1), f(pts.x, hi + 0.1), f(pts.y, s0), f(pts.y, s1)];
          for (let k = 0; k < wx.length; k++) if (wx[k] > xlo && wx[k] < xhi && wy[k] > ylo && wy[k] < yhi) coord.push(wy[k]);
        }
        if (s1 - s0 < 0.6) continue;
        const bins = arange(s0, s1 + 1e-6, 0.1);
        const c = histogram(coord, bins);
        let best = 0, run = 0, start = 0, bs = 0;
        c.forEach((cnt, k) => {
          if (cnt === 0) {
            if (run === 0) start = k;
            run++;
            if (run > best) { best = run; bs = start; }
          } else {
            run = 0;
          }
        });
        if (best * 0.1 >= 0.6) {
          const d0 = bins[bs] + 0.05, d1 = bins[bs + best] - 0.05;
          doors.push({
            rooms: [str(a.r.room_id), str(b.r.room_id)], axis,
            from: pyRound(d0, 2), to: pyRound(d1, 2), lo: pyRound(lo, 2), hi: pyRound(hi, 2),
            source: "inferred from LiDAR wall gap",
          });
        }
      }
    }
  }
  return doors;
}

/** Walkable cells (seen or occluded floor = 1) plus door cells (2) through wall gaps. plan is H×W row-major. */
export function walkGrid(plan: ArrayLike<number>, W: number, H: number, doors: Door[], ox: number, oy: number, cs: number): Uint8Array {
  const walk = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) walk[i] = plan[i] === 1 || plan[i] === 2 ? 1 : 0;
  for (const d of doors) {
    let xs: Float64Array, ys: Float64Array;
    if (d.axis === "y") {
      xs = arange(d.from, d.to, cs / 2); ys = arange(d.lo - cs, d.hi + cs, cs / 2);
    } else {
      ys = arange(d.from, d.to, cs / 2); xs = arange(d.lo - cs, d.hi + cs, cs / 2);
    }
    for (const x of xs) {
      for (const y of ys) {
        const ix = Math.trunc((x - ox) / cs), iy = Math.trunc((y - oy) / cs);
        if (ix >= 0 && ix < W && iy >= 0 && iy < H && plan[iy * W + ix] === 0) walk[iy * W + ix] = 2;
      }
    }
  }
  return walk;
}

/** IDW dose at every plan cell centre (float32) and the distance to the nearest reading (0.1 m steps, floor). */
export function planDoseField(plan: Pick<PlanGrid, "w" | "h" | "cell" | "origin">, readings: { x: number; y: number; v: number }[]): { dose: number[]; near_m: number[] } {
  const { w: W, h: H, cell: cs } = plan;
  const [ox, oy] = plan.origin;
  const n = W * H;
  const gx = new Float64Array(n), gy = new Float64Array(n);
  for (let iy = 0; iy < H; iy++) {
    const y = oy + (iy + 0.5) * cs;
    for (let ix = 0; ix < W; ix++) { gx[iy * W + ix] = ox + (ix + 0.5) * cs; gy[iy * W + ix] = y; }
  }
  const rx = readings.map((r) => r.x), ry = readings.map((r) => r.y);
  const d = idw(gx, gy, rx, ry, readings.map((r) => r.v));
  const dose = new Array<number>(n), near = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let m = 1e9;
    for (let j = 0; j < rx.length; j++) {
      const dx = gx[i] - rx[j], dy = gy[i] - ry[j];
      const dd = dx * dx + dy * dy;
      if (dd < m) m = dd;
    }
    near[i] = Math.trunc(Math.min(Math.sqrt(m) * 10, 255)) / 10;   // MVP quantisation (0.1 m, floor)
    dose[i] = Math.fround(d[i]);
  }
  return { dose, near_m: near };
}

// ---------------------------------------------------------------- samples and photos
export function buildPhotos(snap: string, outDir: string): PrepPhoto[] {
  fs.mkdirSync(path.join(outDir, "photos"), { recursive: true });
  return readCsv(path.join(snap, "photos", "index.csv")).map((r) => {
    const item: PrepPhoto = {
      id: str(r.photo_id), x: fx(r.x), y: fx(r.y), z: fx(r.z), yaw: fx(r.yaw, 1), room: orNull(r.room_id),
      assets: str(r.asset_ids).split(";").filter(Boolean), hfov: fx(r.hfov_deg, 1),
    };
    for (const [key, col, ext] of [["rgb", "file", "jpg"], ["gamma", "gamma_file", "png"], ["thermal", "thermal_preview_file", "png"]] as const) {
      const rel0 = r[col];
      if (!rel0) continue;
      const src = path.join(snap, "photos", rel0);
      if (!isFile(src)) continue;
      const rel = `photos/${item.id}-${key}.${ext}`;
      fs.copyFileSync(src, path.join(outDir, rel));
      item[key] = rel;
    }
    return item;
  });
}

export function buildSwabs(snap: string): PrepSwab[] {
  const best = new Map<string, PrepSwab>();
  for (const r of readCsv(path.join(snap, "swabs.csv"))) {
    const id = str(r.swab_id);
    let s = best.get(id);
    if (!s) {
      s = {
        id, x: fx(r.x), y: fx(r.y), z: fx(r.z), surface: str(r.surface), room: orNull(r.room_id),
        asset: orNull(r.asset_id), area_cm2: fx(r.area_cm2, 1), lab: str(r.lab_id), sampled: str(r.sampled_at), results: [],
      } as unknown as PrepSwab;
      best.set(id, s);
    }
    s.results.push({ nuc: str(r.nuclide), Bq: fnum(r.activity_Bq, 4), mda: fnum(r.mda_Bq, 4), below_mda: str(r.flags).includes("below_mda") });
  }
  for (const s of best.values()) {
    const det = s.results.filter((x) => !x.below_mda);
    s.detected = [...det].sort((a, b) => -(a.Bq || 0) - -(b.Bq || 0));
    const mx = det.length ? Math.max(...det.map((x) => x.Bq || 0)) : 0;
    s.max_Bq_cm2 = pyRound(mx / (s.area_cm2 || 100), 5);
  }
  return [...best.values()];
}

export function buildAir(snap: string): PrepAir[] {
  const out = new Map<string, PrepAir>();
  for (const r of readCsv(path.join(snap, "air_samples.csv"))) {
    const id = str(r.sample_id);
    let s = out.get(id);
    if (!s) {
      s = {
        id, sampler: str(r.sampler_id), type: str(r.sampler_type), room: orNull(r.room_id),
        x: fx(r.x), y: fx(r.y), z: fx(r.z), volume_m3: fx(r.volume_m3, 3), results: [],
      };
      out.set(id, s);
    }
    s.results.push({ nuc: str(r.nuclide), c: fnum(r.concentration_Bq_m3, 4), mda: fnum(r.mda_Bq_m3, 4), below_mda: str(r.flags).includes("below_mda") });
  }
  return [...out.values()];
}

// ---------------------------------------------------------------- documents
/** A finite double as m * 2^e with integer m. */
function dyadic(d: number): [bigint, number] {
  if (d === 0) return [0n, 0];
  let e = 0;
  while (!Number.isInteger(d)) { d *= 2; e--; }   // exact: doubling never rounds
  return [BigInt(d), e];
}

/** num / den rounded once to the nearest double (sticky bit keeps the rounding correct). */
function ratioToNumber(numer: bigint, denom: bigint): number {
  if (denom < 0n) { numer = -numer; denom = -denom; }
  const neg = numer < 0n;
  if (neg) numer = -numer;
  const shift = Math.max(0, 80 - (numer.toString(2).length - denom.toString(2).length));
  let q = (numer << BigInt(shift)) / denom;
  const rem = (numer << BigInt(shift)) % denom;
  q = q * 2n + (rem ? 1n : 0n);
  const v = Number(q) / 2 ** (shift + 1);
  return neg ? -v : v;
}

/**
 * Least-squares line y = s*x + o, like np.polyfit(x, y, 1), but solved exactly in rational arithmetic and
 * rounded once: GA drawings are drawn to an exact scale, so items often land on a rounding tie (x.xxx5)
 * where last-bit noise in the fit would decide the third decimal.
 */
function polyfit1(x: number[], y: number[]): [number, number] {
  if (![...x, ...y].every(Number.isFinite)) return [NaN, NaN];
  const dx = x.map(dyadic), dy = y.map(dyadic);
  const E = Math.min(0, ...dx.map((f) => f[1]), ...dy.map((f) => f[1]));
  const X = dx.map(([m, e]) => m << BigInt(e - E)), Y = dy.map(([m, e]) => m << BigInt(e - E));   // values * 2^-E
  const n = BigInt(x.length);
  let sx = 0n, sy = 0n, sxx = 0n, sxy = 0n;
  for (let i = 0; i < X.length; i++) { sx += X[i]; sy += Y[i]; sxx += X[i] * X[i]; sxy += X[i] * Y[i]; }
  const den = n * sxx - sx * sx;   // common scale factors cancel in the slope; the intercept carries one 2^-E
  const slope = ratioToNumber(n * sxy - sx * sy, den);
  const intercept = ratioToNumber(sxx * sy - sx * sxy, den * (1n << BigInt(-E)));
  return [slope, intercept];
}

/** Fit the legacy GA drawing (SVG px) to the survey frame using room outlines, then express every drawn item in metres. */
export function georeferenceGa(svg: string, rooms: CsvRow[], legacyIds: CsvRow[], assets: CsvRow[]) {
  const rects = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)]
    .map((m) => ({ pos: m.index, px: [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] }));
  const texts = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]+)<\/text>/g)].map((m) => ({ pos: m.index, text: m[3] }));
  const items: { label: string; px: number[] }[] = [];
  for (const r of rects) {
    const nxt = texts.find((t) => t.pos > r.pos);
    if (nxt) items.push({ label: nxt.text.trim(), px: r.px });
  }
  const byCode = new Map<string, CsvRow>();
  for (const r of rooms) byCode.set(str(r.code), r);
  const A: [number, number, number, number][] = [];
  for (const it of items) {
    const r = byCode.get(it.label);
    if (!r) continue;
    const [x, y, w, h] = it.px;
    A.push([x, num(r.x_min), y, num(r.y_max)]);
    A.push([x + w, num(r.x_max), y + h, num(r.y_min)]);
  }
  if (A.length < 2) return null;
  const px = A.map((a) => a[0]), mx = A.map((a) => a[1]), py = A.map((a) => a[2]), my = A.map((a) => a[3]);
  const [sx, ox] = polyfit1(px, mx), [sy, oy] = polyfit1(py, my);
  const tagToObj = new Map<string, [string, string, string][]>();
  const setdefault = (k: string, v: [string, string, string][]) => {
    const have = tagToObj.get(k);
    if (have) return have;
    tagToObj.set(k, v);
    return v;
  };
  for (const lid of legacyIds) setdefault(str(lid.value), []).push([str(lid.object_id), str(lid.object_kind), str(lid.confidence)]);
  for (const a of assets) setdefault(str(a.code), [[str(a.asset_id), "asset", "confirmed"]]);
  for (const r of rooms) setdefault(str(r.code), [[str(r.room_id), "room", "confirmed"]]);
  const centre = new Map<string, [number, number]>();
  for (const a of assets) centre.set(str(a.asset_id), [num(a.centroid_x), num(a.centroid_y)]);
  for (const r of rooms) centre.set(str(r.room_id), [(num(r.x_min) + num(r.x_max)) / 2, (num(r.y_min) + num(r.y_max)) / 2]);
  const out = items.map((it) => {
    const [x, y, w, h] = it.px;
    const [xa, xb] = [sx * x + ox, sx * (x + w) + ox].sort((a, b) => a - b);
    const [ya, yb] = [sy * y + oy, sy * (y + h) + oy].sort((a, b) => a - b);
    const cx = (xa + xb) / 2, cy = (ya + yb) / 2;
    const scored = (tagToObj.get(it.label) ?? []).map(([o, k, c]) => {
      const ce = centre.get(o);
      return { object_id: o, kind: k, tag_confidence: c, offset_m: ce ? pyRound(Math.hypot(ce[0] - cx, ce[1] - cy), 3) : null };   // eslint-disable-line no-restricted-properties -- same as np.hypot
    }).sort((a, b) => (Number(a.offset_m === null) - Number(b.offset_m === null)) || ((a.offset_m || 0) - (b.offset_m || 0)));
    const best = scored[0];
    return {
      label: it.label, x_min: npRound(xa, 3), x_max: npRound(xb, 3), y_min: npRound(ya, 3), y_max: npRound(yb, 3),
      object_id: best?.object_id ?? null, kind: best?.kind ?? null, tag_confidence: best?.tag_confidence ?? null,
      offset_m: best ? best.offset_m : null, candidates: scored,
    };
  });
  let se = 0;
  for (let i = 0; i < px.length; i++) se += (sx * px[i] + ox - mx[i]) ** 2 + (sy * py[i] + oy - my[i]) ** 2;
  return {
    scale: [npRound(sx, 5), npRound(sy, 5)], offset: [npRound(ox, 4), npRound(oy, 4)],
    fit_residual_m: pyRound(Math.sqrt(se / px.length), 4), items: out,
  };
}

export type DocumentRow = Record<string, unknown> & { kind: string; valid_from_version: number; valid_to_version: number | null; georef?: unknown };

export function buildDocuments(bundle: string): DocumentRow[] {
  const ddir = path.join(bundle, "documents"), reg = path.join(bundle, "registry");
  const opt = (f: string) => (fs.existsSync(path.join(reg, f)) ? readCsv(path.join(reg, f)) : []);
  const rooms = opt("rooms.csv"), legacy = opt("legacy_ids.csv"), assets = opt("assets.csv");
  const index = path.join(ddir, "index.csv");
  if (!fs.existsSync(index)) return [];
  return readCsv(index).map((r) => {
    const d: DocumentRow = { ...r, kind: str(r.kind), valid_from_version: iopt(r.valid_from_version) || 1, valid_to_version: iopt(r.valid_to_version) };
    const f = path.join(ddir, str(r.file));
    if (r.file && isFile(f)) {
      d.content = fs.readFileSync(f, "utf8");
      if (r.format === "svg" && r.kind === "ga") d.georef = georeferenceGa(d.content as string, rooms, legacy, assets);
    }
    if (r.companion_file && isFile(path.join(ddir, r.companion_file))) d.companion = readJson(path.join(ddir, r.companion_file));
    return d;
  });
}

export function buildDiffs(bundle: string): Record<string, any>[] {
  const ddir = path.join(bundle, "diffs");
  if (!fs.existsSync(ddir)) return [];
  const out: Record<string, any>[] = [];
  for (const name of fs.readdirSync(ddir).sort()) {
    const d = path.join(ddir, name);
    if (!isFile(path.join(d, "diff.json"))) continue;
    const j = readJson<Record<string, any>>(path.join(d, "diff.json"));
    const csv = path.join(d, "dose_diff.csv");
    j.cells = (fs.existsSync(csv) ? readCsv(csv) : []).map((r) => ({
      x: fnum(r.x, 3), y: fnum(r.y, 3), a: fnum(r.D_A, 4), b: fnum(r.D_B, 4),
      delta: fnum(r.delta, 4), ratio: fnum(r.ratio, 3), sig: r.significant === "True", room: orNull(r.room_id),
    }));
    let vox: number[][] = [];
    const ply = path.join(d, "changed_voxels.ply");
    if (fs.existsSync(ply)) {
      const v = readPly(ply, ["x", "y", "z"]).cols;
      vox = Array.from(v.x, (x, i) => [npRound(x, 2), npRound(v.y[i], 2), npRound(v.z[i], 2)]);
    }
    j.changed_voxels = vox;
    j.id = name;
    out.push(j);
  }
  return out;
}

export function coverageRows(rows: CsvRow[]): Record<string, string | number | boolean | null>[] {
  return rows.map((r) => {
    const o: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of Object.entries(r)) {
      if (k === "room_id" || k === "asset_id" || k === "last_surveyed") o[k] = v || null;
      else if (k === "surveyed") o[k] = v === "True";
      else o[k] = fopt(v);
    }
    return o;
  });
}
