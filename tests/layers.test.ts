import { DEFAULT_LAYERS, LAYER_GROUPS } from "../src/frontend/twin/lib/layers";

test("six report layers, every key mapped once", () => {
  expect(LAYER_GROUPS.map((g) => g.layer)).toEqual(["Geometry", "Dose", "Assets & rooms", "Records", "Coverage & unknowns", "Version & provenance"]);
  const keys = LAYER_GROUPS.flatMap((g) => g.items.map((i) => i.key));
  expect(new Set(keys).size).toBe(keys.length);
  expect([...keys].sort()).toEqual(Object.keys(DEFAULT_LAYERS).sort());
  expect(DEFAULT_LAYERS.gaOverlay).toBe(false);
  expect(DEFAULT_LAYERS.changes).toBe(false);
  expect(DEFAULT_LAYERS.doseColours).toBe(true);
  expect(LAYER_GROUPS.flatMap((g) => g.items).find((i) => i.key === "readings")!.label).toBe("Individual readings");
});

test("every item has exactly one kind of target", () => {
  for (const i of LAYER_GROUPS.flatMap((g) => g.items)) {
    const t = i.target as Record<string, unknown>;
    expect(Object.keys(t).length).toBe(1);
  }
});
