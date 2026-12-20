import type { PrepReading } from "../../../common/prepTypes";

/** MVP rule: strongest readings ≥ 10 µSv/h, skipping any within 2.5 m (xy) of one already kept; at most 4. */
export function hotspots(rs: PrepReading[]): PrepReading[] {
  const kept: PrepReading[] = [];
  for (const r of [...rs].sort((a, b) => b.v - a.v)) {
    if (r.v < 10) break;
    if (kept.some((h) => Math.hypot(h.x - r.x, h.y - r.y) < 2.5)) continue;
    kept.push(r);
    if (kept.length === 4) break;
  }
  return kept;
}
