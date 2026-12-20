import type { PlanGridJson, PrepDiff, PrepMeta } from "../src/common/prepTypes";
import type { ApprovalStatus, SnapshotInfo } from "../src/common/TwinIpc";
import { activeBimPath, changesSummary, contributingTags, coverageLine, effectiveView, tagList, viewStatus } from "../src/frontend/twin/lib/aggregate";
import { AGE_STOPS, ageRange, ageRGB, fieldCells } from "../src/frontend/twin/lib/doseField";
import { parsePlanGrid } from "../src/frontend/twin/lib/planGrid";
import { acceptAttach, initialTwinState, resetForSnapshot } from "../src/frontend/twin/storeState";
import { prepJson } from "./fixtures";

const snap = (v: number, status: ApprovalStatus, agg = true): SnapshotInfo => {
  const tag = `v${String(v).padStart(3, "0")}`;
  return { tag, version: v, bimPath: `B12_${tag}.bim`, status, approvalsWritable: true, ...(agg && v > 1 ? { aggregateBimPath: `B12_${tag}_agg.bim` } : {}) };
};
const source = (tag: string, readings = 1) => ({ tag, version: Number(tag.slice(1)), status: null, readings, points: 0, dose_cells: 0 });
const aggMeta = (through: string, sources: ReturnType<typeof source>[]): Pick<PrepMeta, "aggregate"> =>
  ({ aggregate: { through, rule: "latest wins", sources, excluded: [] } });

test("the aggregate view needs a built aggregate; otherwise the snapshot is shown", () => {
  expect(effectiveView(snap(1, "approved"), "aggregate")).toBe("snapshot");
  expect(effectiveView(snap(3, "approved", false), "aggregate")).toBe("snapshot");
  expect(effectiveView(snap(3, "approved"), "aggregate")).toBe("aggregate");
  expect(activeBimPath(snap(3, "approved"), "aggregate")).toBe("B12_v003_agg.bim");
  expect(activeBimPath(snap(1, "approved"), "aggregate")).toBe("B12_v001.bim");
  expect(activeBimPath(snap(3, "approved"), "snapshot")).toBe("B12_v003.bim");
});

test("an aggregate is approved only when every survey it uses is approved now", () => {
  const all = [snap(1, "approved"), snap(2, "pending_review"), snap(3, "approved")];
  expect(viewStatus(all[2], "snapshot", all).status).toBe("approved");
  // before data loads: every snapshot up to the current one is assumed to contribute
  const early = viewStatus(all[2], "aggregate", all);
  expect(early.status).toBe("pending_review");
  expect(early.aggregate?.pending).toEqual(["v002"]);
  // v002 fully superseded: contributes nothing, so the aggregate is approved
  const meta = aggMeta("v003", [source("v001"), source("v002", 0), source("v003")]);
  expect(viewStatus(all[2], "aggregate", all, meta)).toEqual({
    status: "approved", aggregate: { through: "v003", surveys: ["v001", "v003"], pending: [], rejected: [], unknown: [] },
  });
  // a contributing survey rejected after the aggregate was built: not usable until rebuilt
  const rejected = [snap(1, "rejected"), snap(2, "approved"), snap(3, "approved")];
  expect(viewStatus(rejected[2], "aggregate", rejected, meta).status).toBe("unknown");
  expect(viewStatus(rejected[2], "aggregate", rejected, meta).aggregate?.rejected).toEqual(["v001"]);
});

test("contributing surveys count samples too, and always include the latest", () => {
  const info = aggMeta("v004", [source("v001", 0), { ...source("v002", 0), photos: 2 }, source("v003", 0), source("v004", 0)]).aggregate!;
  expect(contributingTags(info)).toEqual(["v002", "v004"]);
  expect(tagList(["v001", "v002", "v003", "v004", "v005", "v006"])).toBe("v001, v002, v003, v004 +2 more");
});

test("changes summary says what the layer can show, including when there is nothing to compare", () => {
  const code = (id: string) => `RM-${id}`;
  expect(changesSummary({ tag: "v001", parent_snapshot_id: null }, null, code).text).toBe("v001 is the first snapshot: nothing to compare with.");
  expect(changesSummary({ tag: "v004", parent_snapshot_id: "p" }, null, code).text).toMatch(/No diff was supplied/);

  const b12 = changesSummary(prepJson<PrepMeta>("v002", "meta"), prepJson<PrepDiff>("v002", "diff"), code);
  expect(b12.text).toMatch(/^v001 → v002: 51 of 753 dose cells measured in both changed significantly \(\d+ up, \d+ down\); 333 LiDAR voxels changed; 1 asset removed\.$/);
  expect(b12.up + b12.down).toBe(51);

  const partial = { from_version: 15, to_version: 16, cells: [], changed_voxels: [], assets: { added: [], moved: [], removed: [] },
    coverage: { newly_blind: 0, newly_seen: 9, only_in_second: ["a"] } } as unknown as PrepDiff;
  const p = changesSummary({ tag: "v016", parent_snapshot_id: "p" }, partial, code);
  expect(p.text).toBe("v015 → v016: no area was dose-surveyed in both, so dose could not be compared; no geometry change detected; surveyed now but not in v015: RM-a.");
  expect(p.newRooms).toEqual(["RM-a"]);
});

test("coverage line: per-survey surface coverage, or floor seen by any survey in an aggregate", () => {
  expect(coverageLine({ surface_seen_pct: 64.94, blind_spot_area_m2: 1.4375, rooms_surveyed: 4, rooms_inaccessible: 0 })).toBe("Surface seen 64.9% · blind spots 1.44 m²");
  expect(coverageLine({ surface_seen_pct: null, floor_seen_pct: 97.2, blind_spot_area_m2: 14.875, rooms_surveyed: 17, rooms_inaccessible: 0 })).toBe("Floor seen by any survey 97.2% · blind spots 14.88 m²");
});

test("data age ramp: oldest dark → newest light, cells coloured only where a survey covers the dose", () => {
  expect(ageRGB(0)).toEqual(AGE_STOPS[0]);
  expect(ageRGB(1)).toEqual(AGE_STOPS[AGE_STOPS.length - 1]);
  const g = parsePlanGrid(prepJson<PlanGridJson>("v002_agg", "plan_grid"));
  expect(ageRange(g)).toEqual([1, 2]);
  const cells = fieldCells(g, "age");
  expect(cells.length).toBeGreaterThan(0);
  expect(cells.length).toBeLessThanOrEqual([...g.owner!].filter((v) => v > 0).length);
  expect(ageRange(parsePlanGrid(prepJson<PlanGridJson>("v002", "plan_grid")))).toBeUndefined();
  expect(fieldCells(parsePlanGrid(prepJson<PlanGridJson>("v002", "plan_grid")), "age")).toEqual([]);
});

test("the view preference survives snapshot switches; a stale attach for the other view is rejected", () => {
  const s = { ...initialTwinState(), view: "aggregate" as const, current: snap(2, "approved") };
  expect(resetForSnapshot(s, snap(3, "approved")).view).toBe("aggregate");
  expect(acceptAttach(s, "v002", 1, 1, "aggregate")).toBe(true);
  expect(acceptAttach(s, "v002", 1, 1, "snapshot")).toBe(false);
});
