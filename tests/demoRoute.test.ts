import type { PlanGridJson, PrepAsset, PrepReading, PrepTrajectory } from "../src/common/prepTypes";
import { demoEndpoints, nearestWalkable, reachableFrom } from "../src/frontend/twin/lib/demoRoute";
import { type PlanGrid, parsePlanGrid, planCell } from "../src/frontend/twin/lib/planGrid";
import { planRoute } from "../src/frontend/twin/lib/route";
import { prepJson } from "./fixtures";

/** 1 m grid, w×h, walkable where the row string has "." */
function grid(rows: string[]): PlanGrid {
  const h = rows.length, w = rows[0].length, n = w * h;
  const walk = new Uint8Array(n);
  rows.forEach((row, iy) => [...row].forEach((c, ix) => { walk[iy * w + ix] = c === "." ? 1 : 0; }));
  return { origin: [0, 0], cell: 1, w, h, codes: {}, plan: new Uint8Array(n), walk, doseCovered: new Uint8Array(n), dose: new Float32Array(n), nearM: new Float32Array(n), doors: [] };
}
const reading = (x: number, y: number, v: number, asset: string | null = null) => ({ x, y, v, asset }) as PrepReading;
const box = (asset_id: string, code: string, x0: number, y0: number, x1: number, y1: number, active = true) =>
  ({ asset_id, code, x_min: x0, y_min: y0, x_max: x1, y_max: y1, centroid_x: (x0 + x1) / 2, centroid_y: (y0 + y1) / 2, active }) as PrepAsset;
const traj = (x: number, y: number): PrepTrajectory => ({ points: [[x, y, 0]], stations: [] });

test("nearestWalkable snaps to floor and gives up beyond maxM", () => {
  const g = grid(["#....", "#....", "#####"]);
  expect(nearestWalkable(g, 0.2, 0.5)).toBe(planCell(g, 1.5, 0.5));
  expect(nearestWalkable(g, 2.5, 10, 3)).toBe(-1);
});

test("reachableFrom does not leak through diagonal gaps (no corner cutting)", () => {
  const g = grid([".#", "#."]);
  const r = reachableFrom(g, 0);
  expect([...r]).toEqual([1, 0, 0, 0]);
});

test("ends beside the active asset at the peak reading, on floor reachable from the entry", () => {
  // room on the left, wall with a door at y=3, room on the right; the tank occupies x 6–8, y 0–2 (not walkable)
  const g = grid([
    "...#..##.",
    "...#..##.",
    "...#.....",
    ".........",
    "...#.....",
  ]);
  const e = demoEndpoints(g, traj(0.5, 0.5), [reading(1, 1, 1), reading(7, 2.2, 900, "T1")], [box("T1", "TANK-1", 6, 0, 8, 2), box("C1", "CAB-1", 0, 4, 1, 5)]);
  if ("err" in e) throw new Error(e.err);
  expect(e.target).toBe("TANK-1");
  expect(e.a).toEqual([0.5, 0.5]);
  // the free cell touching the tank closest to its centroid (7, 1)
  expect([[5.5, 0.5], [5.5, 1.5], [8.5, 0.5], [8.5, 1.5], [6.5, 2.5], [7.5, 2.5]]).toContainEqual(e.b);
  expect("err" in planRoute(g, e.a, e.b)).toBe(false);
});

test("falls back to the nearest active asset, then to the peak reading itself", () => {
  const g = grid(["......", "......"]);
  const removed = box("T1", "GONE", 4, 0, 5, 1, false);
  const near = demoEndpoints(g, traj(0.5, 0.5), [reading(4.5, 1.5, 50, "T1")], [removed, box("P1", "PUMP-1", 5, 1, 6, 2)]);
  expect("err" in near ? near.err : near.target).toBe("PUMP-1");
  const none = demoEndpoints(g, traj(0.5, 0.5), [reading(4.5, 1.5, 50)], []);
  expect("err" in none ? none.err : none.target).toBe("peak reading");
});

test("skips a hot reading right next to the entry when a further one exists", () => {
  const g = grid(["............"]);
  const assets = [box("C1", "CHARGER", 1, 0.8, 2, 1), box("T1", "TANK", 10, 0.8, 11, 1)];
  const e = demoEndpoints(g, traj(0.5, 0.5), [reading(1.5, 0.5, 500, "C1"), reading(10.5, 0.5, 40, "T1")], assets);
  expect("err" in e ? e.err : e.target).toBe("TANK");
  const onlyNear = demoEndpoints(g, traj(0.5, 0.5), [reading(1.5, 0.5, 500, "C1")], assets);
  expect("err" in onlyNear ? onlyNear.err : onlyNear.target).toBe("CHARGER");
});

test("reports an error instead of throwing when there is nothing to route", () => {
  const g = grid(["##", "##"]);
  expect(demoEndpoints(g, traj(0.5, 0.5), [reading(1, 1, 1)], [])).toEqual({ err: "Robot entry point is not on surveyed floor in this snapshot." });
  expect(demoEndpoints(grid([".."]), { points: [], stations: [] }, [], [])).toEqual({ err: "No trajectory or readings to place a demo route." });
});

test("B12 v002: demo route is plannable and ends beside the peak-dose asset", () => {
  const g = parsePlanGrid(prepJson<PlanGridJson>("v002", "plan_grid"));
  const readings = prepJson<PrepReading[]>("v002", "readings");
  const e = demoEndpoints(g, prepJson<PrepTrajectory>("v002", "trajectory"), readings, prepJson<PrepAsset[]>("v002", "assets"));
  if ("err" in e) throw new Error(e.err);
  const peak = readings.reduce((p, r) => (r.v > p.v ? r : p));
  expect(e.target).toBe(peak.asset_code);
  const r = planRoute(g, e.a, e.b);
  if ("err" in r) throw new Error(r.err);
  expect(r.short.len).toBeGreaterThan(5);
});
