import type { PrepLegacyId, PrepReading } from "../../../common/prepTypes";

export interface XYBox { x_min: number; y_min: number; x_max: number; y_max: number }

/** Readings whose xy lies within `pad` metres of the box (MVP readingsNearBox). */
export function readingsNearBox(rs: PrepReading[], box: XYBox, pad = 1.0): PrepReading[] {
  return rs.filter((r) => r.x >= box.x_min - pad && r.x <= box.x_max + pad && r.y >= box.y_min - pad && r.y <= box.y_max + pad);
}

export interface DoseStats { max: number; median: number; n: number; top: PrepReading }

/** Max / median (MVP upper median: sorted[n >> 1]) / count of measured readings. */
export function doseStats(rs: PrepReading[]): DoseStats | null {
  if (!rs.length) return null;
  const sorted = rs.map((r) => r.v).sort((a, b) => a - b);
  const top = rs.reduce((a, b) => (a.v >= b.v ? a : b));
  return { max: top.v, median: sorted[sorted.length >> 1], n: rs.length, top };
}

export interface LegacyRow { scheme: string; value: string; confidence: string; duplicateOf: string[] }

/** Legacy identifiers of one object, each flagged with other objects carrying the same value. */
export function legacyRows(ids: PrepLegacyId[], objectId: string): LegacyRow[] {
  return ids.filter((l) => l.object_id === objectId).map((l) => ({
    scheme: l.scheme,
    value: l.value,
    confidence: l.confidence,
    duplicateOf: [...new Set(ids.filter((o) => o.value === l.value && o.object_id !== objectId).map((o) => o.object_id))],
  }));
}
