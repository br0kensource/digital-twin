import type { SnapshotInfo } from "../src/common/TwinIpc";
import { acceptAttach, initialTwinState, resetForSnapshot, type TwinState } from "../src/frontend/twin/storeState";

test("resetForSnapshot clears selection/route/data, keeps view prefs", () => {
  const base = initialTwinState();
  const s = {
    ...base,
    selection: { elementId: "0x1", kind: "asset" },
    route: { ...base.route, a: [1, 1], b: [2, 2], speed: 1.2 },
    colorMode: "room",
    data: {} as any,
    layers: { ...base.layers, changes: true },
  } as TwinState;
  const r = resetForSnapshot(s, { tag: "v002" } as SnapshotInfo);
  expect(r.selection).toBeUndefined();
  expect(r.route.a).toBeUndefined();
  expect(r.route.b).toBeUndefined();
  expect(r.route.speed).toBe(1.2);
  expect(r.colorMode).toBe("room");
  expect(r.data).toBeUndefined();
  expect(r.layers.changes).toBe(true);
  expect(r.current?.tag).toBe("v002");
});

test("a stale attach (older token or different snapshot) is rejected", () => {
  const base = { ...initialTwinState(), current: { tag: "v002" } as SnapshotInfo };
  expect(acceptAttach(base, "v002", 2, 2)).toBe(true);
  expect(acceptAttach(base, "v001", 1, 1)).toBe(false);
  expect(acceptAttach(base, "v002", 1, 2)).toBe(false);
});
