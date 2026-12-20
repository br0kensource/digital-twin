import type { PrepAsset, PrepLegacyId, PrepReading } from "../src/common/prepTypes";
import { fmtDose, fmtPrecise } from "../src/frontend/twin/lib/dose";
import { doseStats, legacyRows, readingsNearBox } from "../src/frontend/twin/lib/inspect";
import { prepJson } from "./fixtures";

const rs = prepJson<PrepReading[]>("v002", "readings");
const assets = prepJson<PrepAsset[]>("v002", "assets");

test("dose near T002 peaks at the hotspot", () => {
  const t002 = assets.find((a) => a.code === "AS-PR-02-T002")!;
  const s = doseStats(readingsNearBox(rs, t002))!;
  expect(s.max).toBe(1338.6);
  expect(s.top.v).toBe(1338.6);
  expect(s.n).toBeGreaterThan(5);
  expect(s.median).toBeLessThan(s.max);
});

test("doseStats of nothing is null", () => expect(doseStats([])).toBeNull());

test("V-2110 is flagged duplicate on both objects", () => {
  const ids = prepJson<PrepLegacyId[]>("v002", "legacy_ids");
  const owners = [...new Set(ids.filter((l) => l.value === "V-2110").map((l) => l.object_id))];
  expect(owners.length).toBe(2);
  for (const o of owners) expect(legacyRows(ids, o).find((r) => r.value === "V-2110")!.duplicateOf.length).toBe(1);
  const confirmedOnly = legacyRows(ids, assets.find((a) => a.code === "AS-PR-02-T002")!.asset_id);
  expect(confirmedOnly.every((r) => r.duplicateOf.length === 0 || r.value === "V-2110")).toBe(true);
});

test("formats", () => {
  expect(fmtPrecise(1338.6)).toBe("1338.6");
  expect(fmtPrecise(67.9226)).toBe("67.9");
  expect(fmtPrecise(0.0834)).toBe("0.083");
  expect(fmtDose(1338.6)).toBe("1339");
  expect(fmtDose(12.34)).toBe("12.3");
  expect(fmtDose(null)).toBe("—");
});
