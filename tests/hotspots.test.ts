import type { PrepReading } from "../src/common/prepTypes";
import { hotspots } from "../src/frontend/twin/lib/hotspots";
import { prepJson } from "./fixtures";

test("v002 hotspots (MVP merge rule)", () => {
  expect(hotspots(prepJson<PrepReading[]>("v002", "readings")).map((h) => h.v)).toEqual([1338.6, 262, 134.4, 110]);
});
test("v001 strongest hotspot", () => expect(hotspots(prepJson<PrepReading[]>("v001", "readings"))[0].v).toBe(1417.5));
test("nothing above 10 µSv/h → no hotspots", () => {
  expect(hotspots([{ v: 9.9, x: 0, y: 0 } as PrepReading])).toEqual([]);
});
