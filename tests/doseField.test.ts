import type { PlanGridJson } from "../src/common/prepTypes";
import { fieldCells } from "../src/frontend/twin/lib/doseField";
import { cellCenter, parsePlanGrid, planCell } from "../src/frontend/twin/lib/planGrid";
import { prepJson } from "./fixtures";

const g = parsePlanGrid(prepJson<PlanGridJson>("v002", "plan_grid"));

test("planCell maps metres to row-major cells", () => {
  expect(planCell(g, -1, 5)).toBe(-1);
  expect(planCell(g, 0.6, 12.2)).toBe(Math.floor((12.2 - g.origin[1]) / 0.25) * 88 + 2);
  const c = planCell(g, 7.6, 18.3);
  const [x, y] = cellCenter(g, c);
  expect(Math.abs(x - 7.6)).toBeLessThanOrEqual(0.125);
  expect(Math.abs(y - 18.3)).toBeLessThanOrEqual(0.125);
});

test("parsePlanGrid keeps float32 dose values", () => {
  expect(g.dose).toBeInstanceOf(Float32Array);
  expect(g.dose.length).toBe(88 * 85);
});

test("dose field: walkable/obstacle cells only, extrapolated cells faded", () => {
  const cells = fieldCells(g, "dose");
  const expected = [...g.walk].filter((w, i) => w > 0 || g.plan[i] === 5).length;
  expect(cells.length).toBe(expected);
  expect(new Set(cells.map((c) => c.alpha))).toEqual(new Set([225, 110]));
});

test("coverage field colours by plan code", () => {
  const cells = fieldCells(g, "coverage");
  expect(cells.length).toBeGreaterThan(0);
  expect(cells.every((c) => c.alpha > 0)).toBe(true);
});
