import { doseRGB, doseT, rampT, u8ToDose } from "../src/frontend/twin/lib/dose";

test("ramp endpoints and stops", () => {
  expect(doseT(0.05)).toBe(0);
  expect(doseT(2000)).toBe(1);
  expect(doseT(1e-9)).toBe(0);
  expect(doseT(1e9)).toBe(1);
  expect(rampT(0)).toEqual([16, 44, 64]);
  expect(rampT(0.2)).toEqual([24, 98, 118]);
  expect(rampT(0.1)).toEqual([20, 71, 91]);
  expect(rampT(1)).toEqual([255, 60, 140]);
});

test("doseRGB composes ramp and log scale", () => {
  expect(doseRGB(1338.6)).toEqual(rampT(doseT(1338.6)));
  expect(doseRGB(0.01)).toEqual([16, 44, 64]);
});

test("u8ToDose inverts the prep encoding", () => {
  expect(u8ToDose(1)).toBeCloseTo(0.01, 6);
  expect(u8ToDose(255)).toBeCloseTo(10 ** 3.5, 3);
});
