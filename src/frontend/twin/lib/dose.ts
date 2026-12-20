/* Dose formatting and the MVP colour ramp (measured dose only). */

/** MVP display rule: ≥100 → 0 dp, ≥10 → 1 dp, ≥1 → 2 dp, else 3 dp. */
export function fmtDose(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  if (v >= 100) return v.toFixed(0);
  if (v >= 10) return v.toFixed(1);
  if (v >= 1) return v.toFixed(2);
  return v.toFixed(3);
}

/** Precise form used for individual readings: 1338.6, ±67.9, 0.083. */
export function fmtPrecise(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  return v >= 1 ? v.toFixed(1) : v.toPrecision(2);
}

/* ---------------- MVP log colour ramp (verbatim from twin-mvp/viewer/app.js) */
export const DOSE_MIN = 0.05;
export const DOSE_MAX = 2000;
export type RGB = [number, number, number];
export const STOPS: [number, RGB][] = [
  [0, [16, 44, 64]], [0.2, [24, 98, 118]], [0.38, [62, 150, 120]], [0.52, [158, 196, 92]],
  [0.64, [240, 200, 80]], [0.76, [246, 146, 64]], [0.88, [232, 82, 70]], [1, [255, 60, 140]],
];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function doseT(v: number): number {
  return clamp((Math.log10(Math.max(v, 1e-4)) - Math.log10(DOSE_MIN)) / (Math.log10(DOSE_MAX) - Math.log10(DOSE_MIN)), 0, 1);
}

export function rampT(t: number): RGB {
  for (let i = 1; i < STOPS.length; i++) {
    if (t <= STOPS[i][0]) {
      const [t0, c0] = STOPS[i - 1], [t1, c1] = STOPS[i], f = (t - t0) / (t1 - t0);
      return [c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + (c1[2] - c0[2]) * f];
    }
  }
  return [...STOPS[STOPS.length - 1][1]] as RGB;
}

export const doseRGB = (v: number): RGB => rampT(doseT(v));

/** Inverse of prep's dose_to_u8 (log10 range −2 … 3.5 over 1 … 255). */
export const u8ToDose = (u: number): number => 10 ** (-2 + ((u - 1) / 254) * 5.5);

export const cssRGB = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
