/* eslint-disable @typescript-eslint/naming-convention -- field names are the prep JSON format (snake_case, shared with prep_bundle.py) */
/* Point cloud: voxel decimation, IDW dose from measured readings, and the 16-byte points.bin record. */
import { type NumArray, readPly } from "./io";
import { rint } from "./numeric";

export const VOXEL_M = 0.09;          // point cloud decimation (as MVP)
export const DOSE_LOG_MIN = -2.0;     // log10 uSv/h range for 8-bit encoding
export const DOSE_LOG_MAX = 3.5;
/** Columns kept from the PLY. Data honesty: only geometry and segmentation, never any per-point dose column. */
export const POINT_FIELDS = ["x", "y", "z", "cls", "room", "asset"] as const;
/** x, y, z float32 · dose u8 · room u8 · cls u8 · asset i8 (packed, little-endian). */
export const POINT_RECORD_BYTES = 16;

export interface Points {
  n: number;
  x: Float32Array | Float64Array;
  y: Float32Array | Float64Array;
  z: Float32Array | Float64Array;
  cls: NumArray;
  room: NumArray;
  asset: NumArray;
}

type Ctor = new (n: number) => NumArray;

export function readPoints(file: string): Points {
  const { n, cols } = readPly(file, POINT_FIELDS);
  for (const k of POINT_FIELDS) if (!cols[k]) throw new Error(`${file}: point cloud has no ${k} column`);
  return { n, ...(cols as unknown as Omit<Points, "n">) };
}

export function selectPoints(p: Points, idx: ArrayLike<number>): Points {
  const n = idx.length;
  const pick = <A extends NumArray>(a: A): A => {
    const out = new (a.constructor as Ctor)(n) as A;
    for (let i = 0; i < n; i++) out[i] = a[idx[i]];
    return out;
  };
  return { n, x: pick(p.x), y: pick(p.y), z: pick(p.z), cls: pick(p.cls), room: pick(p.room), asset: pick(p.asset) };
}

export function concatPoints(parts: Points[]): Points {
  const n = parts.reduce((s, p) => s + p.n, 0);
  const cat = (k: keyof Omit<Points, "n">) => {
    const out = new ((parts[0]?.[k] ?? new Float32Array(0)).constructor as Ctor)(n);
    let o = 0;
    for (const p of parts) { out.set(p[k], o); o += p.n; }
    return out;
  };
  return { n, x: cat("x") as Float32Array, y: cat("y") as Float32Array, z: cat("z") as Float32Array, cls: cat("cls"), room: cat("room"), asset: cat("asset") };
}

/** Python compares a float32 column with a Python float in float32 (NumPy 2 promotion rules). */
export const asColumnType = (a: NumArray, v: number) => (a instanceof Float32Array ? Math.fround(v) : v);

/** Indices (ascending) of the first point in each voxel, like np.unique(key, return_index=True) then sort. */
export function voxelDownsample(p: Points, voxel: number): Uint32Array {
  const f32 = p.x instanceof Float32Array && p.y instanceof Float32Array && p.z instanceof Float32Array;
  const v = f32 ? Math.fround(voxel) : voxel;
  const q = f32 ? (a: number) => Math.floor(Math.fround(a / v)) : (a: number) => Math.floor(a / v);
  const n = p.n;
  const kx = new Float64Array(n), ky = new Float64Array(n), kz = new Float64Array(n);
  let mx = Infinity, my = Infinity, mz = Infinity, My = -Infinity, Mz = -Infinity;
  for (let i = 0; i < n; i++) {
    kx[i] = q(p.x[i]); ky[i] = q(p.y[i]); kz[i] = q(p.z[i]);
    if (kx[i] < mx) mx = kx[i];
    if (ky[i] < my) my = ky[i];
    if (kz[i] < mz) mz = kz[i];
    if (ky[i] > My) My = ky[i];
    if (kz[i] > Mz) Mz = kz[i];
  }
  const dy = My - my + 1, dz = Mz - mz + 1;
  const seen = new Set<number>();
  const keep: number[] = [];
  for (let i = 0; i < n; i++) {
    const flat = ((kx[i] - mx) * dy + (ky[i] - my)) * dz + (kz[i] - mz);
    if (!seen.has(flat)) {
      seen.add(flat);
      keep.push(i);
    }
  }
  return Uint32Array.from(keep);
}

/**
 * Inverse-distance weighting in log10 space from the k nearest measured readings (plan distance).
 * Ties for the k-th place go to the earlier reading. (numpy's argpartition leaves that order unspecified,
 * so the Python reference can pick either one; such cells are the only expected differences.)
 * With no readings every value is 0 (the Python version fails there).
 */
export function idw(qx: ArrayLike<number>, qy: ArrayLike<number>, rx: ArrayLike<number>, ry: ArrayLike<number>, rv: ArrayLike<number>, k = 8, power = 2.0): Float64Array {
  const nq = qx.length, nr = rx.length;
  const out = new Float64Array(nq);
  if (!nr) return out;
  const lv = new Float64Array(nr);
  for (let j = 0; j < nr; j++) lv[j] = Math.log10(Math.max(rv[j], 1e-3));
  const kk = Math.min(k, nr);
  const bd = new Float64Array(kk), bl = new Float64Array(kk);
  const e = power / 2;
  for (let i = 0; i < nq; i++) {
    const x = qx[i], y = qy[i];
    let cnt = 0;
    for (let j = 0; j < nr; j++) {
      const dx = x - rx[j], dy = y - ry[j];
      const d2 = dx * dx + dy * dy;
      if (cnt === kk && d2 >= bd[kk - 1]) continue;
      let p = cnt < kk ? cnt++ : kk - 1;
      while (p > 0 && bd[p - 1] > d2) { bd[p] = bd[p - 1]; bl[p] = bl[p - 1]; p--; }
      bd[p] = d2; bl[p] = lv[j];
    }
    let sw = 0, swl = 0;
    for (let t = 0; t < kk; t++) {
      const w = 1.0 / Math.max(bd[t], 0.01) ** e;
      sw += w; swl += w * bl[t];
    }
    out[i] = 10 ** (swl / sw);
  }
  return out;
}

export function doseToU8(v: number): number {
  const lv = Math.log10(Math.max(v, 1e-3));
  const q = rint((lv - DOSE_LOG_MIN) / (DOSE_LOG_MAX - DOSE_LOG_MIN) * 254) + 1;
  return Math.min(255, Math.max(1, q));
}

/** Decimate, colour by IDW dose from the readings and pack as points.bin records. */
export function buildPoints(pts: Points, readings: { x: number | null; y: number | null; v: number }[]): Buffer {
  const p = selectPoints(pts, voxelDownsample(pts, VOXEL_M));
  const dose = idw(p.x, p.y, readings.map((r) => r.x ?? NaN), readings.map((r) => r.y ?? NaN), readings.map((r) => r.v));
  const buf = Buffer.alloc(p.n * POINT_RECORD_BYTES);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.length);
  for (let i = 0, o = 0; i < p.n; i++, o += POINT_RECORD_BYTES) {
    dv.setFloat32(o, p.x[i], true);
    dv.setFloat32(o + 4, p.y[i], true);
    dv.setFloat32(o + 8, p.z[i], true);
    dv.setUint8(o + 12, doseToU8(dose[i]));
    dv.setUint8(o + 13, p.room[i]);
    dv.setUint8(o + 14, p.cls[i]);
    dv.setInt8(o + 15, p.asset[i]);
  }
  return buf;
}
