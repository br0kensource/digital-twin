import { doseRGB, type RGB } from "./dose";
import type { PlanGrid } from "./planGrid";

export interface FieldCell { x0: number; y0: number; size: number; rgb: RGB; alpha: number }

/** Extrapolated: further than this from any measured reading (MVP fade rule). */
export const EXTRAPOLATED_M = 1.5;

const COV: Record<number, [number, number, number, number]> = {
  1: [43, 111, 95, 200], 2: [183, 121, 31, 220], 3: [155, 44, 44, 220], 4: [40, 90, 160, 200], 5: [74, 85, 104, 230],
};

/** Data age ramp (one hue, ordinal, validated for the dark view): oldest survey dark blue → this survey light blue. */
export const AGE_STOPS: RGB[] = [[24, 79, 149], [37, 106, 191], [57, 135, 229], [109, 167, 236], [158, 197, 244], [205, 226, 251]];

export function ageRGB(t: number): RGB {
  const x = Math.min(1, Math.max(0, t)) * (AGE_STOPS.length - 1), i = Math.min(AGE_STOPS.length - 2, Math.floor(x)), f = x - i;
  return AGE_STOPS[i].map((v, k) => Math.round(v + (AGE_STOPS[i + 1][k] - v) * f)) as RGB;
}

/** Version range for the age ramp: oldest owning survey → newest. */
export function ageRange(g: PlanGrid): [number, number] | undefined {
  if (!g.owner) return undefined;
  let lo = Infinity, hi = 0;
  for (const v of g.owner) if (v) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return hi ? [lo, hi] : undefined;
}

/** Coloured plan cells (MVP gridImage rules; "age" colours each cell by the survey its dose data comes from). alpha is 0–255. */
export function fieldCells(g: PlanGrid, mode: "dose" | "coverage" | "age"): FieldCell[] {
  const range = mode === "age" ? ageRange(g) : undefined;
  const out: FieldCell[] = [];
  for (let i = 0; i < g.w * g.h; i++) {
    const walk = g.walk[i], code = g.plan[i];
    let rgb: RGB | undefined, alpha = 0;
    if (mode === "dose") {
      if (walk || code === 5) { rgb = doseRGB(g.dose[i]); alpha = g.nearM[i] > EXTRAPOLATED_M ? 110 : 225; }
    } else if (mode === "age") {
      const v = g.owner?.[i];
      if (v && range && (walk || code === 5)) { rgb = ageRGB(range[1] > range[0] ? (v - range[0]) / (range[1] - range[0]) : 1); alpha = 175; }
    } else {
      const c = code ? COV[code] : undefined;
      if (c) { rgb = [c[0], c[1], c[2]]; alpha = c[3]; } else if (walk === 2) { rgb = [59, 130, 246]; alpha = 200; }
      if (rgb && code === 1 && !g.doseCovered[i]) alpha = 110;
    }
    if (!rgb) continue;
    out.push({ x0: g.origin[0] + (i % g.w) * g.cell, y0: g.origin[1] + Math.floor(i / g.w) * g.cell, size: g.cell, rgb, alpha });
  }
  return out;
}
