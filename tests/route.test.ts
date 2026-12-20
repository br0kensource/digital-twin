import type { PlanGridJson, PrepAsset } from "../src/common/prepTypes";
import { cellCenter, parsePlanGrid } from "../src/frontend/twin/lib/planGrid";
import { planRoute } from "../src/frontend/twin/lib/route";
import { prepJson } from "./fixtures";

const g = parsePlanGrid(prepJson<PlanGridJson>("v002", "plan_grid"));
const cab = prepJson<PrepAsset[]>("v002", "assets").find((a) => a.code === "AS-PR-02-C003")!;

test("v002 regression: entrance → C003", () => {
  const r = planRoute(g, [0.6, 12.2], [cab.x_max + 0.6, cab.centroid_y]);
  if ("err" in r) throw new Error(r.err);
  expect(r.short.len).toBeCloseTo(16.97, 2);
  expect(r.alara.len).toBeCloseTo(23.66, 2);
  expect(r.savePct).toBeCloseTo(68.97, 1);
  expect(r.extraM).toBeCloseTo(6.68, 2);
  expect(r.short.transit).toBeCloseTo(0.6598, 3);
  expect(r.alara.transit).toBeCloseTo(0.2047, 3);
  expect(r.alara.total).toBeCloseTo(2 * r.alara.transit + r.alara.task, 9);
  expect(r.alara.mx).toBeLessThan(r.short.mx);
});

test("speed and task time feed the estimate", () => {
  const slow = planRoute(g, [0.6, 12.2], [cab.x_max + 0.6, cab.centroid_y], 0.4, 0);
  if ("err" in slow) throw new Error(slow.err);
  expect(slow.short.transit).toBeCloseTo(2 * 0.6598, 2);
  expect(slow.short.task).toBe(0);
});

test("planRoute edge cases", () => {
  expect(planRoute(g, [-5, -5], [1, 12])).toEqual({ err: "Start or end is not on surveyed floor in this snapshot." });
  const wall = [...g.walk].findIndex((w, i) => !w && g.plan[i] !== 5);
  expect("err" in planRoute(g, cellCenter(g, wall), [0.6, 12.2])).toBe(true);
  const same = planRoute(g, [0.6, 12.2], [0.6, 12.2]);
  expect("err" in same ? -1 : same.short.len).toBe(0);
  expect("err" in same ? -1 : same.savePct).toBe(0);
});
