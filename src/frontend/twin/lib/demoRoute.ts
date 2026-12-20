/* Data-driven demo route: where the robot entered → beside the asset next to the highest measured reading. Works for any bundle layout. */
import type { PrepAsset, PrepReading, PrepTrajectory } from "../../../common/prepTypes";
import { cellCenter, type PlanGrid } from "./planGrid";

const len = (dx: number, dy: number) => Math.sqrt(dx * dx + dy * dy);

/** Readings closer than this to the entry are skipped when choosing the target, so the demo is never a 1 m hop. */
export const DEMO_MIN_TARGET_M = 5;

export interface DemoEndpoints {
  a: [number, number];
  b: [number, number];
  /** Asset code (or "peak reading") the route ends beside. */
  target: string;
}

/** Nearest walkable cell to (x, y) within maxM, or −1. */
export function nearestWalkable(g: PlanGrid, x: number, y: number, maxM = 3): number {
  const cx = Math.floor((x - g.origin[0]) / g.cell), cy = Math.floor((y - g.origin[1]) / g.cell), r = Math.ceil(maxM / g.cell);
  let best = -1, bestD = Infinity;
  for (let iy = Math.max(0, cy - r); iy <= Math.min(g.h - 1, cy + r); iy++) {
    for (let ix = Math.max(0, cx - r); ix <= Math.min(g.w - 1, cx + r); ix++) {
      const i = iy * g.w + ix;
      if (!g.walk[i]) continue;
      const [px, py] = cellCenter(g, i), d = len(px - x, py - y);
      if (d <= maxM && d < bestD) { bestD = d; best = i; }
    }
  }
  return best;
}

/** Walkable cells connected to s. 4-connectivity gives the same reachable set as the planner's 8-connected moves without corner cutting. */
export function reachableFrom(g: PlanGrid, s: number): Uint8Array {
  const seen = new Uint8Array(g.w * g.h), queue = [s];
  seen[s] = 1;
  for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
    const ix = i % g.w, iy = (i / g.w) | 0;
    for (const [jx, jy] of [[ix + 1, iy], [ix - 1, iy], [ix, iy + 1], [ix, iy - 1]]) {
      if (jx < 0 || jy < 0 || jx >= g.w || jy >= g.h) continue;
      const j = jy * g.w + jx;
      if (g.walk[j] && !seen[j]) { seen[j] = 1; queue.push(j); }
    }
  }
  return seen;
}

/** Distance in plan from a point to an axis-aligned box (0 inside). */
function boxDist(x: number, y: number, b: { x_min: number; y_min: number; x_max: number; y_max: number }): number {
  return len(Math.max(b.x_min - x, 0, x - b.x_max), Math.max(b.y_min - y, 0, y - b.y_max));
}

/**
 * Start: the walkable cell nearest the robot's first trajectory pose (else the first reading).
 * End: the reachable cell closest to the active asset beside the peak reading at least DEMO_MIN_TARGET_M from the entry
 * (else the overall peak), or the peak reading itself when no active asset exists.
 */
export function demoEndpoints(g: PlanGrid, trajectory: PrepTrajectory | undefined, readings: PrepReading[], assets: PrepAsset[]): DemoEndpoints | { err: string } {
  const entry = trajectory?.points[0] ?? (readings[0] ? [readings[0].x, readings[0].y] : undefined);
  if (!entry) return { err: "No trajectory or readings to place a demo route." };
  const s = nearestWalkable(g, entry[0], entry[1]);
  if (s < 0) return { err: "Robot entry point is not on surveyed floor in this snapshot." };
  if (!readings.length) return { err: "No dose readings in this snapshot." };

  const far = readings.filter((r) => len(r.x - entry[0], r.y - entry[1]) >= DEMO_MIN_TARGET_M);
  const peak = (far.length ? far : readings).reduce((p, r) => (r.v > p.v ? r : p));
  const active = assets.filter((x) => x.active);
  const asset = active.find((x) => x.asset_id === peak.asset)
    ?? active.reduce<PrepAsset | undefined>((best, x) => (!best || boxDist(peak.x, peak.y, x) < boxDist(peak.x, peak.y, best) ? x : best), undefined);
  const dist = asset
    ? (x: number, y: number) => boxDist(x, y, asset) + 1e-3 * len(x - asset.centroid_x, y - asset.centroid_y)
    : (x: number, y: number) => len(x - peak.x, y - peak.y);

  const reach = reachableFrom(g, s);
  let t = -1, tD = Infinity;
  for (let i = 0; i < reach.length; i++) {
    if (!reach[i] || i === s) continue;
    const [x, y] = cellCenter(g, i), d = dist(x, y);
    if (d < tD) { tD = d; t = i; }
  }
  if (t < 0) return { err: "No reachable floor beside the peak reading." };
  return { a: cellCenter(g, s), b: cellCenter(g, t), target: asset?.code ?? "peak reading" };
}
