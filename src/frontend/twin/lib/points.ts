import { doseT, rampT, type RGB, u8ToDose } from "./dose";

/** Voxel-decimated point cloud from prep (16-byte LE records: f4 x,y,z · u1 dose · u1 room · u1 cls · i1 asset). */
export interface PointSet { n: number; xyz: Float32Array; dose: Uint8Array; room: Uint8Array; cls: Uint8Array; asset: Int8Array }

export const POINT_RECORD_BYTES = 16;

export function decodePoints(bytes: Uint8Array): PointSet {
  const n = Math.floor(bytes.byteLength / POINT_RECORD_BYTES);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ps: PointSet = { n, xyz: new Float32Array(n * 3), dose: new Uint8Array(n), room: new Uint8Array(n), cls: new Uint8Array(n), asset: new Int8Array(n) };
  for (let i = 0, o = 0; i < n; i++, o += POINT_RECORD_BYTES) {
    ps.xyz[i * 3] = dv.getFloat32(o, true);
    ps.xyz[i * 3 + 1] = dv.getFloat32(o + 4, true);
    ps.xyz[i * 3 + 2] = dv.getFloat32(o + 8, true);
    ps.dose[i] = dv.getUint8(o + 12);
    ps.room[i] = dv.getUint8(o + 13);
    ps.cls[i] = dv.getUint8(o + 14);
    ps.asset[i] = dv.getInt8(o + 15);
  }
  return ps;
}

export type PointColorMode = "dose" | "geometry" | "room";
export const DOSE_BINS = 24;
export const ROOM_COLS: RGB[] = [[86, 156, 214], [197, 134, 192], [78, 201, 176], [220, 170, 90], [160, 160, 230], [230, 120, 120]];
export const CLS_COLS: Record<number, RGB> = { 1: [58, 70, 86], 2: [138, 151, 168], 3: [91, 102, 117], 4: [74, 163, 223], 6: [74, 163, 223], 9: [192, 160, 96] };
const UNKNOWN_CLS: RGB = [150, 150, 150];
const ASSET_COL: RGB = [46, 212, 191];

export interface PointBin { rgb: RGB; xyz: Float64Array }

/** Group points under the section cut into few colour bins (few draw calls). */
export function binPoints(ps: PointSet, mode: PointColorMode, cutHeight: number): PointBin[] {
  const keyOf = (i: number): [string, RGB] => {
    if (mode === "dose") {
      const b = Math.min(DOSE_BINS - 1, Math.floor(doseT(u8ToDose(ps.dose[i])) * DOSE_BINS));
      return [`d${b}`, rampT((b + 0.5) / DOSE_BINS)];
    }
    if (mode === "room") { const c = ROOM_COLS[ps.room[i] % ROOM_COLS.length]; return [c.join(","), c]; }
    const c = ps.asset[i] >= 0 ? ASSET_COL : CLS_COLS[ps.cls[i]] ?? UNKNOWN_CLS;
    return [c.join(","), c];
  };
  const groups = new Map<string, { rgb: RGB; idx: number[] }>();
  for (let i = 0; i < ps.n; i++) {
    if (ps.xyz[i * 3 + 2] > cutHeight) continue;
    const [k, rgb] = keyOf(i);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { rgb, idx: [] }));
    g.idx.push(i);
  }
  return [...groups.values()].map(({ rgb, idx }) => {
    const xyz = new Float64Array(idx.length * 3);
    idx.forEach((i, j) => { xyz[j * 3] = ps.xyz[i * 3]; xyz[j * 3 + 1] = ps.xyz[i * 3 + 1]; xyz[j * 3 + 2] = ps.xyz[i * 3 + 2]; });
    return { rgb, xyz };
  });
}
