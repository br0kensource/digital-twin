import fs from "node:fs";
import path from "node:path";
import type { PrepRoom } from "../src/common/prepTypes";
import { binPoints, decodePoints } from "../src/frontend/twin/lib/points";
import { prepDir, prepJson } from "./fixtures";

const ps = decodePoints(new Uint8Array(fs.readFileSync(path.join(prepDir, "v002", "points.bin"))));

test("decodes the 16-byte record layout", () => {
  expect(ps.n).toBeGreaterThan(100_000);
  expect(ps.xyz.length).toBe(ps.n * 3);
  expect(Math.max(...ps.dose.slice(0, 5000))).toBeGreaterThan(1);
});

test("dose mode uses at most 24 bins and keeps every point under the cut exactly once", () => {
  const bins = binPoints(ps, "dose", 2.2);
  let below = 0;
  for (let i = 0; i < ps.n; i++) if (ps.xyz[i * 3 + 2] <= 2.2) below++;
  expect(bins.length).toBeLessThanOrEqual(24);
  expect(bins.reduce((s, b) => s + b.xyz.length / 3, 0)).toBe(below);
  expect(below).toBeLessThan(ps.n);
});

test("room/geometry modes are small palettes", () => {
  expect(binPoints(ps, "room", 99).length).toBeLessThanOrEqual(6);
  expect(binPoints(ps, "geometry", 99).length).toBeLessThanOrEqual(8);
});

test("points line up with room boxes (≥98% of room-tagged points inside bbox ± 0.35 m)", () => {
  const rooms = prepJson<PrepRoom[]>("v002", "rooms");
  const byIdx = new Map(rooms.map((r) => [r.idx, r]));
  let inside = 0, tagged = 0;
  for (let i = 0; i < ps.n; i++) {
    const r = byIdx.get(ps.room[i]);
    if (!r) continue;
    tagged++;
    const x = ps.xyz[i * 3], y = ps.xyz[i * 3 + 1];
    if (x >= r.x_min - 0.35 && x <= r.x_max + 0.35 && y >= r.y_min - 0.35 && y <= r.y_max + 0.35) inside++;
  }
  expect(tagged).toBeGreaterThan(ps.n * 0.5);
  expect(inside / tagged).toBeGreaterThanOrEqual(0.98);
});
