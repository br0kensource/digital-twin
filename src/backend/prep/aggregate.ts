/* eslint-disable @typescript-eslint/naming-convention -- field names are the prep JSON format (snake_case, shared with prep_bundle.py) */
/* Aggregate twin through a snapshot: the most recent survey covering an area wins (AGG_RULE). Port of build_aggregate. */
import * as fs from "node:fs";
import * as path from "node:path";
import type { Door } from "../../common/prepTypes";
import { planDoseField, walkGrid } from "./layers";
import { maxOrNull, medianUpper, npRound, pyRound } from "./numeric";
import { buildPoints, concatPoints, type Points, selectPoints } from "./points";
import { type Files, type Log, NEAR_PAD_M, type SnapshotState, writeFiles } from "./snapshot";

export const AGG_DOSE_RADIUS_M = 1.5;     // a survey "covers" dose within this distance of its readings (= the app's extrapolation fade)
export const AGG_SAMPLE_RADIUS_M = 1.0;   // a later swab or photo within this distance supersedes an earlier one
export const AGG_RULE = "Per 0.25 m plan cell, the most recent survey that covered it wins: dose readings from the latest survey "
  + `with a reading within ${AGG_DOSE_RADIUS_M.toFixed(1)} m, LiDAR points from the latest survey that saw the cell. `
  + `Swabs and photos are kept unless a later survey sampled within ${AGG_SAMPLE_RADIUS_M.toFixed(1)} m; air samplers `
  + "show their latest sample. Registry, records and documents come from the latest survey. "
  + "Rejected surveys are left out.";

interface GridLike { w: number; h: number; cell: number; origin: [number, number] }

export function cellIndex(plan: GridLike, x: ArrayLike<number>, y: ArrayLike<number>): Int32Array {
  const { w: W, h: H, cell: cs } = plan;
  const [ox, oy] = plan.origin;
  const out = new Int32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const ix = Math.min(W - 1, Math.max(0, Math.floor((x[i] - ox) / cs)));
    const iy = Math.min(H - 1, Math.max(0, Math.floor((y[i] - oy) / cs)));
    out[i] = iy * W + ix;
  }
  return out;
}

/** groups[i] = items of survey i (oldest first). Keep an item unless a later survey has one within radius. */
export function latestByLocation<T extends { x: number; y: number }>(groups: T[][], radius: number): [number, T][] {
  const kept: [number, T][] = [];
  const r2 = radius ** 2;
  groups.forEach((items, i) => {
    const later = groups.slice(i + 1).flat();
    for (const it of items) {
      let m = Infinity;
      for (const l of later) m = Math.min(m, (l.x - it.x) ** 2 + (l.y - it.y) ** 2);
      if (!later.length || m >= r2) kept.push([i, it]);
    }
  });
  return kept;
}

/** Cells inside a room never seen by any survey (plan code 2), as row-run rectangles grouped per room. */
export function blindSpotFeatures(codes: ArrayLike<number>, rooms: { room_id: string; x_min: number; y_min: number; x_max: number; y_max: number }[], plan: GridLike) {
  const { w: W, h: H, cell: cs } = plan;
  const [ox, oy] = plan.origin;
  const xs = Array.from({ length: W }, (_, i) => ox + (i + 0.5) * cs);
  const ys = Array.from({ length: H }, (_, i) => oy + (i + 0.5) * cs);
  const taken = new Uint8Array(W * H);
  const feats: any[] = [];
  let total = 0;
  for (const r of rooms) {
    const m = new Uint8Array(W * H);
    let n = 0;
    for (let iy = 0; iy < H; iy++) {
      const yin = ys[iy] >= r.y_min && ys[iy] <= r.y_max;
      for (let ix = 0; ix < W; ix++) {
        const k = iy * W + ix;
        const inside = yin && xs[ix] >= r.x_min && xs[ix] <= r.x_max;
        if (inside && !taken[k] && codes[k] === 2) { m[k] = 1; n++; }
        if (inside) taken[k] = 1;
      }
    }
    if (!n) continue;
    const polys: number[][][][] = [];
    for (let iy = 0; iy < H; iy++) {
      for (let ix = 0; ix < W; ix++) {
        if (!m[iy * W + ix] || (ix > 0 && m[iy * W + ix - 1])) continue;
        let b = ix;
        while (b < W && m[iy * W + b]) b++;
        const x0 = npRound(ox + ix * cs, 3), x1 = npRound(ox + b * cs, 3);
        const y0 = npRound(oy + iy * cs, 3), y1 = npRound(oy + (iy + 1) * cs, 3);
        polys.push([[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]);
      }
    }
    total += n;
    feats.push({
      type: "Feature", geometry: { type: "MultiPolygon", coordinates: polys },
      properties: {
        blind_spot_id: `agg-blind-${String(feats.length + 1).padStart(5, "0")}`, kind: "not_seen_by_any_survey",
        room_id: r.room_id, area_m2: pyRound(n * cs * cs, 4),
      },
    });
  }
  return { fc: { type: "FeatureCollection", features: feats }, area: total * cs * cs };
}

/** Composite twin through the last state (states oldest first). False when the plan grids don't line up. */
export function buildAggregate(states: SnapshotState[], outDir: string, excluded: { tag: string; reason: string }[], log: Log): boolean {
  const last = states[states.length - 1];
  const F = last.files;
  const plan0 = F.plan_grid;
  for (const s of states) {
    const g = s.files.plan_grid;
    if (g.w !== plan0.w || g.h !== plan0.h || g.cell !== plan0.cell || g.origin[0] !== plan0.origin[0] || g.origin[1] !== plan0.origin[1]) {
      log(`${last.tag}_agg: skipped, plan grid of ${s.tag} does not line up with ${last.tag}`);
      return false;
    }
  }
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, "photos"), { recursive: true });
  const n = plan0.w * plan0.h;

  // ---- per-cell ownership: latest survey wins
  const doseOwner = new Int32Array(n).fill(-1), geoOwner = new Int32Array(n).fill(-1);
  states.forEach((s, i) => {
    s.near.forEach((d, k) => { if (d <= AGG_DOSE_RADIUS_M) doseOwner[k] = i; });
    for (const k of cellIndex(plan0, s.pts.x, s.pts.y)) geoOwner[k] = i;
  });

  const readings: any[] = [];
  const ptsParts: Points[] = [];
  const used: Record<string, Record<string, number>> = {};
  states.forEach((s, i) => {
    const rs = s.files.readings as any[];
    const own = cellIndex(plan0, rs.map((r) => r.x), rs.map((r) => r.y));
    const mine = rs.filter((_, k) => doseOwner[own[k]] === i).map((r) => ({ ...r, src: s.tag }));
    const pc = cellIndex(plan0, s.pts.x, s.pts.y);
    const keep: number[] = [];
    for (let k = 0; k < s.pts.n; k++) if (geoOwner[pc[k]] === i) keep.push(k);
    const p = selectPoints(s.pts, keep);
    readings.push(...mine);
    ptsParts.push(p);
    let cells = 0;
    for (const o of doseOwner) if (o === i) cells++;
    used[s.tag] = { readings: mine.length, points: p.n, dose_cells: cells };
  });
  const pts = concatPoints(ptsParts);

  // ---- plan grid: latest codes, but floor seen by any survey stays seen; doors from every survey
  const codes = Uint8Array.from(last.planCodes);
  const seenAny = new Uint8Array(n), dcov = new Uint8Array(n);
  for (const s of states) {
    for (let k = 0; k < n; k++) {
      if (s.planCodes[k] === 1) seenAny[k] = 1;
      dcov[k] |= s.doseCovered[k];
    }
  }
  for (let k = 0; k < n; k++) if (seenAny[k] && codes[k] === 2) codes[k] = 1;
  const doorMap = new Map<string, Door>();
  for (const s of states) {
    for (const d of s.files.plan_grid.doors as Door[]) {
      doorMap.set(JSON.stringify([[...d.rooms].sort(), d.axis, pyRound(d.lo, 1)]), d);
    }
  }
  const doors = [...doorMap.values()];
  const walk = walkGrid(codes, plan0.w, plan0.h, doors, plan0.origin[0], plan0.origin[1], plan0.cell);
  const plan: Record<string, any> = {
    origin: plan0.origin, cell: plan0.cell, w: plan0.w, h: plan0.h, codes: plan0.codes,
    plan: Array.from(codes), dose_covered: Array.from(dcov), walk: Array.from(walk), doors,
    owner: Array.from(doseOwner, (o) => (o >= 0 ? states[o].version : 0)),
  };
  Object.assign(plan, planDoseField(plan as GridLike & { w: number }, readings));

  // ---- samples
  const swabs = latestByLocation(states.map((s) => s.files.swabs), AGG_SAMPLE_RADIUS_M).map(([i, sw]: [number, any]) => ({ ...sw, src: states[i].tag }));
  const latestSampler = new Map<string, number>();
  states.forEach((s, i) => { for (const a of s.files.air) latestSampler.set(a.sampler, i); });
  const air = states.flatMap((s, i) => (s.files.air as any[]).filter((a) => latestSampler.get(a.sampler) === i).map((a) => ({ ...a, src: s.tag })));
  const photos = latestByLocation(states.map((s) => s.files.photos), AGG_SAMPLE_RADIUS_M).map(([i, ph]: [number, any]) => {
    const s = states[i];
    const item: any = { ...ph, id: `${s.tag}-${ph.id}`, src: s.tag };   // photo ids repeat between surveys
    for (const key of ["rgb", "gamma", "thermal"]) {
      if (!ph[key]) continue;
      const rel = `photos/${item.id}-${key}.${String(ph[key]).split(".").pop()}`;
      fs.copyFileSync(path.join(s.outDir, ph[key]), path.join(outDir, rel));
      item[key] = rel;
    }
    return item;
  });
  for (const [kind, items] of [["swabs", swabs], ["air", air], ["photos", photos]] as const) {
    for (const it of items) used[it.src][kind] = (used[it.src][kind] ?? 0) + 1;
  }

  // ---- coverage: latest survey that surveyed each room / saw each asset
  const covRooms = new Map<string, any>(), covAssets = new Map<string, any>();
  for (const s of states) {
    for (const [rid, c] of s.covRooms) {
      const prev = covRooms.get(rid);
      if (c.surveyed || !(prev && prev.surveyed)) covRooms.set(rid, { ...c, src: c.surveyed ? s.tag : null });
    }
    for (const [aid, c] of s.covAssets) {
      if ((c.surface_seen_pct || 0) > 0 || !covAssets.has(aid)) covAssets.set(aid, { ...c });
    }
  }
  const { fc: blind, area: blindArea } = blindSpotFeatures(codes, F.rooms, plan0);
  const { w: W, cell: cs } = plan0;
  const [ox, oy] = plan0.origin;
  let floorN = 0, floorSeen = 0;
  for (let k = 0; k < n; k++) {
    const x = ox + ((k % W) + 0.5) * cs, y = oy + (Math.floor(k / W) + 0.5) * cs;
    const inRooms = (F.rooms as any[]).some((r) => x >= r.x_min && x <= r.x_max && y >= r.y_min && y <= r.y_max);
    if (inRooms && (codes[k] === 1 || codes[k] === 2)) {
      floorN++;
      if (codes[k] === 1) floorSeen++;
    }
  }
  const lastSummary = F.coverage.summary || {};
  const summary = {
    rooms_surveyed: [...covRooms.values()].filter((c) => c.surveyed).length,
    rooms_inaccessible: "rooms_inaccessible" in lastSummary ? lastSummary.rooms_inaccessible : 0,
    blind_spot_area_m2: pyRound(blindArea, 4),
    surface_seen_pct: null,   // per-survey surface coverage cannot be combined honestly
    floor_seen_pct: pyRound(100.0 * floorSeen / Math.max(1, floorN), 2),
  };

  // ---- rooms and assets from the latest registry, dose stats from the composite readings
  const rooms = (F.rooms as any[]).map((r) => {
    const vals = readings.filter((x) => x.room === r.room_id).map((x) => x.v);
    const c = covRooms.get(r.room_id) ?? {};
    return {
      ...r, surface_seen_pct: c.surface_seen_pct ?? null, plan_seen_pct: c.plan_seen_pct ?? null,
      dose_covered_pct: c.dose_covered_pct ?? null, last_surveyed: c.src ?? null,
      max_dose: maxOrNull(vals), median_dose: medianUpper(vals), n_readings: vals.length,
    };
  });
  const assets = (F.assets as any[]).map((a) => {
    const near = readings.filter((x) => a.x_min - NEAR_PAD_M <= x.x && x.x <= a.x_max + NEAR_PAD_M
      && a.y_min - NEAR_PAD_M <= x.y && x.y <= a.y_max + NEAR_PAD_M).map((x) => x.v);
    return { ...a, surface_seen_pct: covAssets.get(a.asset_id)?.surface_seen_pct ?? null, max_dose_nearby: a.active ? maxOrNull(near) : null };
  });

  const meta = { ...F.meta };
  meta.metadata = {
    ...meta.metadata, coverage_summary: summary,
    counts: { ...(meta.metadata.counts || {}), dose_readings: readings.length, photos: photos.length, points: pts.n },
  };
  meta.aggregate = {
    through: last.tag, rule: AGG_RULE,
    sources: states.map((s) => ({ tag: s.tag, version: s.version, status: s.status, ...used[s.tag] })),
    excluded,
  };
  const files: Files = {
    ...F, meta, rooms, assets, readings, swabs, air, photos,
    coverage: { rooms: [...covRooms.values()], assets: [...covAssets.values()], blind_spots: blind, summary },
    plan_grid: plan,
    trajectory: { ...F.trajectory, history: states.slice(0, -1).map((s) => ({ tag: s.tag, points: s.files.trajectory.points })) },
  };
  writeFiles(outDir, files);
  log(`${last.tag}_agg: ${states.length} surveys -> ${readings.length} readings, ${pts.n.toLocaleString("en-GB")} points ...`);
  fs.writeFileSync(path.join(outDir, "points.bin"), buildPoints(pts, readings));
  return true;
}

/** (index, surveys to combine, excluded) for every snapshot after the first. Rejected surveys are left out;
 * a rejected snapshot gets no aggregate of its own (use is null). */
export function aggregateJobs<S extends { tag: string; status: string | null }>(states: S[]): [number, S[] | null, { tag: string; reason: string }[]][] {
  const jobs: [number, S[] | null, { tag: string; reason: string }[]][] = [];
  for (let i = 1; i < states.length; i++) {
    if (states[i].status === "rejected") {
      jobs.push([i, null, []]);
      continue;
    }
    const upto = states.slice(0, i + 1);
    jobs.push([i, upto.filter((s) => s.status !== "rejected"), upto.filter((s) => s.status === "rejected").map((s) => ({ tag: s.tag, reason: "rejected at review" }))]);
  }
  return jobs;
}
