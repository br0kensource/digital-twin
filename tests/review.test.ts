import type { PrepDiff, PrepMeta, PrepRoom } from "../src/common/prepTypes";
import { calibrationRows, canApprove, diffSummary } from "../src/frontend/twin/lib/review";
import { prepJson } from "./fixtures";

test("v002 diff summary", () => {
  const s = diffSummary(prepJson<PrepDiff>("v002", "diff"), prepJson<PrepRoom[]>("v002", "rooms"))!;
  expect([s.removed, s.significant, s.compared]).toEqual([1, 51, 753]);
  expect(s.changes.map((c) => c.operation)).toEqual(["remove_asset", "decontaminate"]);
  expect(s.changes[1].factor).toBe(0.2);
  expect(s.byRoom.reduce((n, r) => n + r.significant, 0)).toBe(51);
  expect(s.byRoom.some((r) => r.room === "outside rooms")).toBe(true);
  expect(s.voxels.disappeared).toBe(324);
});

test("baseline has no diff; gating needs name + 4 checks", () => {
  expect(diffSummary(null, [])).toBeNull();
  expect(canApprove({ reviewer: "A", checks: [true, true, true, false] })).toBe(false);
  expect(canApprove({ reviewer: " ", checks: [true, true, true, true] })).toBe(false);
  expect(canApprove({ reviewer: "A", checks: [true, true, true] })).toBe(false);
  expect(canApprove({ reviewer: "A", checks: [true, true, true, true] })).toBe(true);
});

test("all v002 instruments in calibration", () => {
  const rows = calibrationRows(prepJson<PrepMeta>("v002", "meta"));
  expect(rows.length).toBe(4);
  expect(rows.filter((r) => r.inDate === false)).toEqual([]);
  expect(rows.find((r) => r.kind === "localisation")!.inDate).toBeNull();
});
