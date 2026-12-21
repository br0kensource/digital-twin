/* TypeScript prep (src/backend/prep): the checks of prep/test_prep.py, plus helpers that must copy Python/numpy. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AGG_DOSE_RADIUS_M, aggregateJobs, blindSpotFeatures, cellIndex, latestByLocation } from "../src/backend/prep/aggregate";
import { parseCsv } from "../src/backend/prep/io";
import { arange, npRound, pyRound } from "../src/backend/prep/numeric";
import { bundleProblems, prepBundle } from "../src/backend/prep/prepBundle";
import { comparePrep } from "../tools/prep-compare";
import { appRoot, bundleDir, examplesDir } from "./fixtures";

const EXAMPLE_2 = path.join(examplesDir, "example_2");
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));

function checkLatestWins(out: string, aggTag: string) {
  const j = (t: string, n: string) => JSON.parse(fs.readFileSync(path.join(out, t, `${n}.json`), "utf8"));
  const agg = j(aggTag, "readings") as any[];
  const plan = j(aggTag, "plan_grid");
  const tags = (j(aggTag, "meta").aggregate.sources as any[]).map((s) => s.tag);
  const near = Object.fromEntries(tags.map((t) => [t, j(t, "plan_grid").near_m as number[]]));
  const kept = new Set(agg.map((r) => r.id));
  expect(kept.size).toBe(agg.length);
  tags.forEach((t, i) => {
    const rs = j(t, "readings") as any[];
    const cells = cellIndex(plan, rs.map((r) => r.x), rs.map((r) => r.y));
    rs.forEach((r, k) => {
      const coveredLater = tags.slice(i + 1).some((l) => near[l][cells[k]] <= AGG_DOSE_RADIUS_M);
      expect(kept.has(r.id), `${t} reading ${r.id}`).toBe(!coveredLater);
    });
  });
  expect(agg.every((r) => tags.includes(r.src))).toBe(true);
}

describe("Python-compatible number helpers", () => {
  test("pyRound breaks exact ties to even, like Python round()", () => {
    expect(pyRound(0.125, 2)).toBe(0.12);
    expect(pyRound(0.375, 2)).toBe(0.38);
    expect(pyRound(2.675, 2)).toBe(2.67);   // 2.675 is really 2.67499999...
    expect(pyRound(-1.0005, 3)).toBe(-1);   // -1.000499999...
    expect(pyRound(1.23456, 3)).toBe(1.235);
  });
  test("npRound multiplies, rounds half to even, divides, like numpy", () => {
    expect(npRound(2.675, 2)).toBe(2.68);
    expect(npRound(0.125, 2)).toBe(0.12);
  });
  test("arange fills with numpy's start + i * delta rule", () => {
    expect(Array.from(arange(0.1, 1.0, 0.1))).toEqual([0.1, 0.2, 0.30000000000000004, 0.4, 0.5, 0.6, 0.7000000000000001, 0.8, 0.9]);
    expect(arange(1, 1, 0.1).length).toBe(0);
  });
  test("parseCsv handles quotes, escaped quotes, CRLF and blank lines", () => {
    expect(parseCsv('a,b\r\n"x,1","say ""hi"""\r\n\r\n,\n')).toEqual([["a", "b"], ["x,1", 'say "hi"'], [], ["", ""]]);
  });
});

describe("aggregate units", () => {
  test("latestByLocation keeps items no later survey resampled", () => {
    const groups = [[{ x: 0, y: 0, n: "old-near" }, { x: 5, y: 5, n: "old-far" }], [{ x: 0.5, y: 0, n: "new" }]];
    expect(latestByLocation(groups, 1.0).map(([, it]) => it.n)).toEqual(["old-far", "new"]);
  });
  test("blind spots as row-run rectangles inside rooms", () => {
    const plan = { origin: [0, 0] as [number, number], cell: 1.0, w: 4, h: 2 };
    const { fc, area } = blindSpotFeatures([2, 2, 1, 2, 1, 1, 1, 0], [{ room_id: "R", x_min: 0, y_min: 0, x_max: 3, y_max: 2 }], plan);
    expect(area).toBe(2.0);   // the code-2 cell at x=3 lies outside the room
    expect(fc.features[0].geometry.coordinates).toEqual([[[[0, 0], [2, 0], [2, 1], [0, 1], [0, 0]]]]);
  });
  test("aggregate jobs leave out rejected surveys", () => {
    const st = [["v001", "approved"], ["v002", "rejected"], ["v003", "pending_review"]].map(([tag, status]) => ({ tag, status }));
    const jobs = aggregateJobs(st);
    expect(jobs[0]).toEqual([1, null, []]);
    expect([jobs[1][0], jobs[1][1]!.map((s) => s.tag), jobs[1][2]]).toEqual([2, ["v001", "v003"], [{ tag: "v002", reason: "rejected at review" }]]);
  });
});

test("bundleProblems explains what is missing", () => {
  const d = tmp("b12-notbundle-");
  expect(bundleProblems(d)).toEqual(["dataset.json is missing", "the snapshots/ folder is missing"]);
  if (fs.existsSync(bundleDir)) expect(bundleProblems(bundleDir)).toEqual([]);
  fs.rmSync(d, { recursive: true });
});

describe.skipIf(!fs.existsSync(path.join(bundleDir, "dataset.json")))("example_1", () => {
  let out: string;
  let tags: string[];
  const j = (tag: string, name: string): any => JSON.parse(fs.readFileSync(path.join(out, tag, `${name}.json`), "utf8"));
  beforeAll(() => {
    out = tmp("b12-prep-");
    tags = prepBundle(bundleDir, out, { name: "B12" });
  });
  afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

  test("tags and facility", () => {
    expect(tags).toEqual(["v001", "v002"]);
    for (const t of tags) expect(j(t, "meta").facility).toEqual({ name: "B12", level: "G" });
  });
  test("facility name defaults to the folder name", () => {
    const d = tmp("b12-prep-name-");
    prepBundle(bundleDir, d, { aggregate: false });
    expect(JSON.parse(fs.readFileSync(path.join(d, "v001", "meta.json"), "utf8")).facility.name).toBe("example_1");
    fs.rmSync(d, { recursive: true });
  });
  test("counts", () => {
    for (const [tag, active] of [["v001", 8], ["v002", 7]] as const) {
      const a = j(tag, "assets");
      expect(a.length).toBe(8);
      expect(a.filter((x: any) => x.active).length).toBe(active);
      expect(j(tag, "readings").length).toBe(552);
      expect(j(tag, "rooms").length).toBe(4);
    }
  });
  test("peak reading in v002", () => {
    const top = j("v002", "readings").reduce((a: any, b: any) => (b.v > a.v ? b : a));
    expect(top.v).toBe(1338.6);
    expect(top.u).toBeCloseTo(67.92, 2);
    expect(top.asset_code).toBe("AS-PR-02-T002");
    expect(j("v002", "assets").find((a: any) => a.code === "AS-PR-02-T002").max_dose_nearby).toBe(1338.6);
  });
  test("plan grid", () => {
    const g = j("v002", "plan_grid");
    expect([g.w, g.h, g.cell]).toEqual([88, 85, 0.25]);
    expect(g.dose.length).toBe(7480);
    expect(g.doors.length).toBe(3);
    expect(g.walk.filter((w: number) => w).length).toBe(3292);
  });
  test("legacy tags and GA georeference", () => {
    expect(j("v002", "assets").map((a: any) => a.legacy_tags).join(" | ")).toContain("V-2110 (unverified)");
    const item = j("v002", "documents").find((d: any) => d.kind === "ga").georef.items.find((i: any) => i.label === "V-2103");
    expect(item.offset_m).toBeCloseTo(0.923, 3);
    expect(j("v002", "assets").find((a: any) => a.asset_id === item.object_id).ga_offset_m).toBeCloseTo(0.923, 3);
  });
  test("documents by version", () => {
    expect(j("v001", "documents").length).toBe(1);
    expect(j("v002", "documents").length).toBe(3);
  });
  test("diff", () => {
    expect(j("v001", "diff")).toBeNull();
    const d = j("v002", "diff");
    expect([d.dose.significant, d.dose.cells_compared]).toEqual([51, 753]);
    expect(d.assets.removed).toEqual(["cc7b0b40-5071-52e6-ac39-4e972229a27d"]);
  });
  test("points.bin", () => {
    const n = fs.statSync(path.join(out, "v002", "points.bin")).size;
    expect(n % 16).toBe(0);
    expect(n / 16).toBeGreaterThan(100_000);
    expect(n / 16).toBeLessThan(160_000);
  });
  test("photos and approvals", () => {
    const ph = j("v002", "photos");
    expect(ph.length).toBe(24);
    for (const p of ph) for (const k of ["rgb", "gamma", "thermal"]) expect(fs.existsSync(path.join(out, "v002", p[k]))).toBe(true);
    for (const t of tags) {
      expect(fs.readFileSync(path.join(out, t, "approvals.jsonl")).equals(fs.readFileSync(path.join(bundleDir, "snapshots", t, "approvals.jsonl")))).toBe(true);
    }
  });
  test("meta", () => {
    const m = j("v002", "meta");
    expect([m.tag, m.version]).toEqual(["v002", 2]);
    expect(m.synthetic_notice).toBe("Procedurally generated. Not real facility or radiation data.");
    expect(m.metadata.files).toBeUndefined();
    expect(m.changes.length).toBe(2);
  });
  test("aggregate v002", () => {
    expect(fs.existsSync(path.join(out, "v002_agg", "points.bin"))).toBe(true);
    expect(fs.existsSync(path.join(out, "v001_agg"))).toBe(false);
    const m = j("v002_agg", "meta");
    expect(m.tag).toBe("v002");
    expect(m.aggregate.sources.map((s: any) => s.tag)).toEqual(["v001", "v002"]);
    expect(m.aggregate.excluded).toEqual([]);
    const cs = j("v002_agg", "coverage").summary;
    expect(cs.surface_seen_pct).toBeNull();
    expect(cs.floor_seen_pct).toBeGreaterThan(90);
    expect(j("v002_agg", "readings").filter((r: any) => r.src === "v002").length).toBe(552);
    expect(cs.blind_spot_area_m2).toBeCloseTo(j("v002", "coverage").summary.blind_spot_area_m2, 3);
    checkLatestWins(out, "v002_agg");
  });
  test("aggregate keeps the latest registry and diff", () => {
    expect(j("v002_agg", "assets").map((a: any) => a.asset_id)).toEqual(j("v002", "assets").map((a: any) => a.asset_id));
    expect(j("v002_agg", "assets").filter((a: any) => a.active).length).toBe(7);
    expect(j("v002_agg", "diff")).toEqual(j("v002", "diff"));
    expect(j("v002_agg", "trajectory").history.map((h: any) => h.tag)).toEqual(["v001"]);
  });
  test("honesty: the prep never names generator ground truth", () => {
    for (const f of fs.readdirSync(path.join(appRoot, "src/backend/prep"))) {
      const src = fs.readFileSync(path.join(appRoot, "src/backend/prep", f), "utf8");
      expect(src).not.toContain("dose" + "_true");
      expect(src).not.toContain("ground" + "_truth");
    }
  });
});

describe.skipIf(!fs.existsSync(path.join(EXAMPLE_2, "dataset.json")))("example_2 (partial surveys build up)", () => {
  let out: string;
  let tags: string[];
  const j = (tag: string, name: string): any => JSON.parse(fs.readFileSync(path.join(out, tag, `${name}.json`), "utf8"));
  beforeAll(() => {
    out = tmp("b12-prep2-");
    tags = prepBundle(EXAMPLE_2, out, { name: "example_2" });
  }, 600_000);
  afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

  test("one aggregate per later snapshot", () => {
    expect(fs.readdirSync(out).filter((d) => d.endsWith("_agg")).sort()).toEqual(tags.slice(1).map((t) => `${t}_agg`));
  });
  test("latest wins", () => {
    for (const t of ["v002_agg", "v009_agg", "v016_agg"]) checkLatestWins(out, t);
  });
  test("builds up", () => {
    const surveyed = tags.slice(1).map((t) => j(`${t}_agg`, "coverage").summary.rooms_surveyed);
    expect(surveyed).toEqual([...surveyed].sort((a, b) => a - b));
    const last = j("v016_agg", "coverage").summary;
    expect(last.rooms_surveyed).toBe(17);
    expect(last.blind_spot_area_m2).toBeLessThan(j("v016", "coverage").summary.blind_spot_area_m2);
    expect(j("v016_agg", "readings").length).toBeGreaterThan(j("v016", "readings").length);
  });
  test("samples", () => {
    const photos = j("v016_agg", "photos");
    expect(new Set(photos.map((p: any) => p.id)).size).toBe(photos.length);
    for (const p of photos) expect(fs.existsSync(path.join(out, "v016_agg", p.rgb))).toBe(true);
    const air = j("v016_agg", "air");
    expect([...new Set(air.map((a: any) => a.sampler))].sort()).toEqual([...new Set(j("v016", "air").map((a: any) => a.sampler))].sort());
    expect(air.every((a: any) => a.src === "v016")).toBe(true);
  });
  test("owner grid", () => {
    const plan = j("v016_agg", "plan_grid");
    expect(plan.owner.length).toBe(plan.w * plan.h);
    expect(plan.owner.every((o: number) => o >= 0 && o <= 16)).toBe(true);
  });
});

// Parity with the reference implementation (prep/prep_bundle.py), when Python with numpy is installed.
const hasNumpy = spawnSync("python3", ["-c", "import numpy"]).status === 0;
describe.skipIf(!hasNumpy || !fs.existsSync(path.join(bundleDir, "dataset.json")))("parity with prep_bundle.py", () => {
  test("example_1: identical apart from verified IDW ties", () => {
    const py = tmp("b12-py-"), ts = tmp("b12-ts-");
    const r = spawnSync("python3", [path.join(appRoot, "prep", "prep_bundle.py"), bundleDir, py, "--name", "B12"], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    prepBundle(bundleDir, ts, { name: "B12" });
    const report = comparePrep(py, ts);
    expect(report.differences).toEqual([]);
    expect(report.folders).toEqual(["v001", "v002", "v002_agg"]);
    fs.rmSync(py, { recursive: true });
    fs.rmSync(ts, { recursive: true });
  });
});
