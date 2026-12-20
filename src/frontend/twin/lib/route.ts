/* Dose-aware route planner — exact port of twin-mvp/viewer/app.js dijkstra() and routeStats(). */
import { EXTRAPOLATED_M } from "./doseField";
import { type PlanGrid, planCell } from "./planGrid";

/** 8-connected Dijkstra over walkable cells, no corner cutting. Edge cost = len, or len·(meanDose + 0.02) for the lowest-dose path. */
export function dijkstra(g: PlanGrid, s: number, t: number, weightByDose: boolean): number[] | null {
  const { w: W, h: H, cell: cs, walk, dose } = g, N = W * H;
  const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  const heap: [number, number][] = [];
  const push = (d: number, i: number) => {
    heap.push([d, i]);
    let k = heap.length - 1;
    while (k) { const q = (k - 1) >> 1; if (heap[q][0] <= heap[k][0]) break; [heap[q], heap[k]] = [heap[k], heap[q]]; k = q; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ;) {
        const l = 2 * k + 1, r = l + 1;
        let m = k;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top;
  };
  dist[s] = 0;
  push(0, s);
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  while (heap.length) {
    const [d, i] = pop();
    if (done[i]) continue;
    done[i] = 1;
    if (i === t) break;
    const ix = i % W, iy = (i / W) | 0;
    for (const [dx, dy] of NB) {
      const jx = ix + dx, jy = iy + dy;
      if (jx < 0 || jy < 0 || jx >= W || jy >= H) continue;
      const j = jy * W + jx;
      if (!walk[j] || done[j]) continue;
      if (dx && dy && (!walk[iy * W + jx] || !walk[jy * W + ix])) continue; // no corner cutting
      const len = (dx && dy ? Math.SQRT2 : 1) * cs, dm = (dose[i] + dose[j]) / 2;
      const nd = d + len * (weightByDose ? dm + 0.02 : 1);
      if (nd < dist[j]) { dist[j] = nd; prev[j] = i; push(nd, j); }
    }
  }
  if (!Number.isFinite(dist[t])) return null;
  const path: number[] = [];
  for (let i = t; i >= 0; i = prev[i]) path.push(i);
  return path.reverse();
}

export interface RouteStats {
  pts: [number, number][];
  len: number;
  time: number;
  /** µSv each way */
  transit: number;
  /** µSv at the task location */
  task: number;
  endDose: number;
  /** in + task + out (µSv) */
  total: number;
  mx: number;
  /** fraction of path cells more than 1.5 m from any reading */
  extrap: number;
}

export function routeStats(g: PlanGrid, path: number[], speed: number, taskMin: number): RouteStats {
  const { w: W, cell: cs } = g;
  let len = 0, uSv = 0, mx = 0, extrap = 0;
  const pts: [number, number][] = [];
  path.forEach((c, k) => {
    const x = g.origin[0] + ((c % W) + 0.5) * cs, y = g.origin[1] + (((c / W) | 0) + 0.5) * cs;
    pts.push([x, y]);
    const dv = g.dose[c];
    mx = Math.max(mx, dv);
    if (g.nearM[c] > EXTRAPOLATED_M) extrap++;
    if (k) {
      const [px, py] = pts[k - 1], l = Math.hypot(x - px, y - py), dm = (g.dose[path[k - 1]] + dv) / 2;
      len += l;
      uSv += (dm * (l / speed)) / 3600;
    }
  });
  const endDose = g.dose[path[path.length - 1]];
  const task = (endDose * taskMin) / 60;
  return { pts, len, time: len / speed, transit: uSv, task, endDose, total: 2 * uSv + task, mx, extrap: extrap / path.length };
}

export type RouteResult = { err: string } | { short: RouteStats; alara: RouteStats; savePct: number; extraM: number };

export function planRoute(g: PlanGrid, a: [number, number], b: [number, number], speed = 0.8, taskMin = 10): RouteResult {
  const s = planCell(g, a[0], a[1]), t = planCell(g, b[0], b[1]);
  if (s < 0 || t < 0 || !g.walk[s] || !g.walk[t]) return { err: "Start or end is not on surveyed floor in this snapshot." };
  const p1 = dijkstra(g, s, t, false), p2 = dijkstra(g, s, t, true);
  if (!p1 || !p2) return { err: "No connected route through surveyed floor and detected door openings." };
  const short = routeStats(g, p1, speed, taskMin), alara = routeStats(g, p2, speed, taskMin);
  return { short, alara, savePct: short.transit > 0 ? (1 - alara.transit / short.transit) * 100 : 0, extraM: alara.len - short.len };
}
