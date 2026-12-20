import type { Door, PlanGridJson } from "../../../common/prepTypes";

/** 0.25 m plan grid of a snapshot: codes, walkable cells (incl. doors), measured IDW dose and nearest-reading distance. */
export interface PlanGrid {
  origin: [number, number];
  cell: number;
  w: number;
  h: number;
  codes: Record<string, string>;
  plan: Uint8Array;
  walk: Uint8Array;
  doseCovered: Uint8Array;
  dose: Float32Array;
  nearM: Float32Array;
  doors: Door[];
  /** Aggregate only: survey version owning each cell's dose data (0 = none). */
  owner?: Uint16Array;
}

export function parsePlanGrid(j: PlanGridJson): PlanGrid {
  return {
    origin: j.origin, cell: j.cell, w: j.w, h: j.h, codes: j.codes, doors: j.doors,
    plan: Uint8Array.from(j.plan), walk: Uint8Array.from(j.walk), doseCovered: Uint8Array.from(j.dose_covered),
    dose: Float32Array.from(j.dose), nearM: Float32Array.from(j.near_m),
    ...(j.owner ? { owner: Uint16Array.from(j.owner) } : {}),
  };
}

/** Row-major cell index of a world point (row 0 at origin y), or −1 outside the grid. */
export function planCell(g: PlanGrid, x: number, y: number): number {
  const ix = Math.floor((x - g.origin[0]) / g.cell), iy = Math.floor((y - g.origin[1]) / g.cell);
  return ix < 0 || iy < 0 || ix >= g.w || iy >= g.h ? -1 : iy * g.w + ix;
}

export function cellCenter(g: PlanGrid, i: number): [number, number] {
  return [g.origin[0] + ((i % g.w) + 0.5) * g.cell, g.origin[1] + (Math.floor(i / g.w) + 0.5) * g.cell];
}
