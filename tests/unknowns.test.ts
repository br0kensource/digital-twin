import { legacyFindings, nextSurvey } from "../src/frontend/twin/lib/unknowns";
import { prepJson } from "./fixtures";

const inp = (t: string) => ({
  legacyIds: prepJson(t, "legacy_ids"), records: prepJson(t, "records"), documents: prepJson(t, "documents"),
  assets: prepJson(t, "assets"), version: Number(t.slice(1)),
});

test("v002 reports 8 findings incl. duplicate V-2110 and V-2103 0.92 m off", () => {
  const f = legacyFindings(inp("v002"));
  expect(f.length).toBe(8);
  expect(f.some((x) => x.kind === "duplicate_tag" && x.tag === "V-2110" && x.level === "bad")).toBe(true);
  expect(f.find((x) => x.kind === "ga_offset" && x.tag === "V-2103")!.offsetM).toBeCloseTo(0.923, 3);
  expect(f.some((x) => x.kind === "ga_absent" && x.tag === "V-2110")).toBe(true);
  expect(f.filter((x) => x.kind === "unknown_reference").map((x) => x.tag).sort()).toEqual(["V-2101", "V-2106", "V-2108"]);
});

test("v001 also has 8 findings, with V-2110 offset instead of absent", () => {
  const f = legacyFindings(inp("v001"));
  expect(f.length).toBe(8);
  expect(f.find((x) => x.kind === "ga_offset" && x.tag === "V-2110")!.offsetM).toBeCloseTo(0.979, 3);
});

test("next-survey list includes low-coverage assets, low dose coverage and blind spots", () => {
  const r = nextSurvey({ coverage: prepJson("v002", "coverage"), assets: prepJson("v002", "assets"), rooms: prepJson("v002", "rooms"), readings: prepJson("v002", "readings") });
  expect(r.some((s) => /AS-ST-01-S001/.test(s))).toBe(true);
  expect(r.some((s) => /RM-ST-01 \(83% of floor/.test(s))).toBe(true);
  expect(r.some((s) => /1\.44 m² of blind spots/.test(s))).toBe(true);
});
