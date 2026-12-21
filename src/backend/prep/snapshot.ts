/* eslint-disable @typescript-eslint/naming-convention -- field names are the prep JSON format (snake_case, shared with prep_bundle.py) */
/* One survey snapshot -> prep/<tag>/ (meta.json ... points.bin, photos/, approvals.jsonl). Port of build_snapshot. */
import * as fs from "node:fs";
import * as path from "node:path";
import { type CsvRow, isFile, readCsv, readJson, readJsonl, writeJson } from "./io";
import { buildAir, buildPhotos, buildPlan, buildReadings, buildSwabs, coverageRows, type DocumentRow, planDoseField, type PlanGrid } from "./layers";
import { fnum, fopt, iopt, maxOrNull, medianUpper } from "./numeric";
import { buildPoints, type Points, readPoints, selectPoints, VOXEL_M, voxelDownsample } from "./points";

export const NEAR_PAD_M = 1.0;   // "readings near an asset" pad (MVP readingsNearBox)

export type Files = Record<string, any>;

/** Everything the aggregate builder needs from one snapshot (decimated points only). */
export interface SnapshotState {
  tag: string;
  version: number;
  outDir: string;
  files: Files;
  pts: Points;
  status: string | null;
  near: number[];
  planCodes: Uint8Array;
  doseCovered: Uint8Array;
  covRooms: Map<string, Record<string, any>>;
  covAssets: Map<string, Record<string, any>>;
}

export type Log = (msg: string) => void;

/** Display label for the facility level(s): codes from levels.csv, else the rooms' level index (0 = G). */
export function levelLabel(regDirs: string[], roomsCsv: CsvRow[]): string | null {
  for (const reg of regDirs) {
    const f = path.join(reg, "levels.csv");
    if (!fs.existsSync(f)) continue;
    const rows = readCsv(f).map((r, i) => ({ r, i, k: Math.trunc(Number(r.index || 0)) }))
      .sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.r);
    const codes = rows.map((r) => r.code || r.index || "");
    if (codes.length) return codes.join(", ");
  }
  const levels = [...new Set(roomsCsv.map((r) => r.level).filter((v): v is string => v !== null && v !== undefined && v !== ""))]
    .sort((a, b) => Number(a) - Number(b));
  return levels.map((v) => (Number(v) === 0 ? "G" : v)).join(", ") || null;
}

export function writeFiles(outDir: string, files: Files): void {
  for (const [name, obj] of Object.entries(files)) writeJson(path.join(outDir, `${name}.json`), obj);
}

export function buildSnapshot(
  bundle: string, vdir: string, outDir: string, ds: any, documents: DocumentRow[], diffs: Record<string, any>[],
  ddMap: Map<string, CsvRow>, name: string | undefined, log: Log,
): SnapshotState {
  const snap = path.join(bundle, "snapshots", vdir);
  fs.mkdirSync(outDir, { recursive: true });
  const metaRaw = readJson<Record<string, any>>(path.join(snap, "metadata.json"));
  delete metaRaw.files;
  const version = Math.trunc(Number(metaRaw.survey_version || Number(vdir.replace(/^v+/, ""))));
  let sha: string | null = null;
  for (const s of ds.snapshots ?? []) if (s.version === version) sha = s.manifest_sha256;
  const reg = path.join(snap, "registry");
  const roomsCsv = readCsv(path.join(reg, "rooms.csv"));
  const assetsCsv = readCsv(path.join(reg, "assets.csv"));
  const legacyIds = readCsv(path.join(reg, "legacy_ids.csv"));
  const roomCode = new Map(roomsCsv.map((r) => [r.room_id ?? "", r.code ?? ""]));
  const assetCode = new Map(assetsCsv.map((a) => [a.asset_id ?? "", a.code ?? ""]));
  const readings = buildReadings(snap, roomCode, assetCode);
  log(`${vdir}: ${readings.length} readings, reading point cloud ...`);

  const pts = readPoints(path.join(snap, "pointcloud.ply"));
  const plan: PlanGrid = buildPlan(snap, pts, roomsCsv);
  Object.assign(plan, planDoseField(plan, readings));

  const covRooms = new Map(coverageRows(readCsv(path.join(snap, "coverage", "rooms.csv"))).map((c) => [String(c.room_id), c]));
  const covAssets = new Map(coverageRows(readCsv(path.join(snap, "coverage", "assets.csv"))).map((c) => [String(c.asset_id), c]));
  const ventFile = path.join(snap, "environment", "ventilation.csv");
  const vent = new Map(fs.existsSync(ventFile) ? readCsv(ventFile).map((v) => [v.room_id ?? "", v]) : []);

  const docs = documents.filter((d) => d.valid_from_version <= version && (d.valid_to_version === null || d.valid_to_version > version));
  const ga = docs.find((d) => d.kind === "ga" && d.georef) as any;
  const gaOffset = new Map<string, number | null>();
  for (const it of ga?.georef.items ?? []) if (it.kind === "asset" && it.object_id && !gaOffset.has(it.object_id)) gaOffset.set(it.object_id, it.offset_m);

  const rooms = roomsCsv.map((r) => {
    const vals = readings.filter((x) => x.room === r.room_id).map((x) => x.v);
    const c = covRooms.get(r.room_id ?? "") ?? {};
    const v: CsvRow = vent.get(r.room_id ?? "") ?? {};
    const dd: CsvRow = ddMap.get(r.room_id ?? "") ?? {};
    return {
      room_id: r.room_id, idx: Math.trunc(Number(r.idx)), code: r.code, room_type: r.room_type, level: r.level,
      x_min: Number(r.x_min), y_min: Number(r.y_min), z_min: Number(r.z_min), x_max: Number(r.x_max), y_max: Number(r.y_max), z_max: Number(r.z_max),
      accessible: r.accessible === "True",
      surface_seen_pct: c.surface_seen_pct ?? null, plan_seen_pct: c.plan_seen_pct ?? null, dose_covered_pct: c.dose_covered_pct ?? null,
      vent_zone: v.zone ?? null, pressure_pa: fopt(v.pressure_pa),
      max_dose: maxOrNull(vals), median_dose: medianUpper(vals), n_readings: vals.length,
      dd_term_id: dd.dd_term_id || null, nda_dd_id: dd.nda_dd_id || null,
    };
  });

  const assets = assetsCsv.map((a) => {
    const box = { x_min: Number(a.x_min), y_min: Number(a.y_min), z_min: Number(a.z_min), x_max: Number(a.x_max), y_max: Number(a.y_max), z_max: Number(a.z_max) };
    const validTo = iopt(a.valid_to_version);
    const near = readings.filter((x) => box.x_min - NEAR_PAD_M <= x.x && x.x <= box.x_max + NEAR_PAD_M
      && box.y_min - NEAR_PAD_M <= x.y && x.y <= box.y_max + NEAR_PAD_M).map((x) => x.v);
    const tags = legacyIds.filter((l) => l.object_id === a.asset_id).map((l) => `${l.value} (${l.confidence})`);
    const dd: CsvRow = ddMap.get(a.asset_id ?? "") ?? {};
    const active = validTo === null || validTo > version;
    return {
      asset_id: a.asset_id, idx: Math.trunc(Number(a.idx)), code: a.code, room_id: a.room_id,
      asset_type: a.asset_type, material: a.material, ...box,
      centroid_x: Number(a.centroid_x), centroid_y: Number(a.centroid_y), centroid_z: Number(a.centroid_z),
      valid_from_version: iopt(a.valid_from_version) || 1, valid_to_version: validTo, active,
      surface_seen_pct: covAssets.get(a.asset_id ?? "")?.surface_seen_pct ?? null,
      max_dose_nearby: active ? maxOrNull(near) : null,
      ga_offset_m: gaOffset.get(a.asset_id ?? "") ?? null,
      legacy_tags: tags.join(", "), dd_term_id: dd.dd_term_id || null,
    };
  });

  const traj = readCsv(path.join(snap, "trajectory.csv"));
  const stations = new Map<string, { id: string; x: number | null; y: number | null }>();
  for (const r of traj) if (r.station_id && !stations.has(r.station_id)) stations.set(r.station_id, { id: r.station_id, x: fnum(r.x, 2), y: fnum(r.y, 2) });

  const diff = diffs.find((d) => d.to_version === version) ?? null;
  const changesFile = path.join(snap, "changes.json");
  const changes = fs.existsSync(changesFile) ? (readJson(changesFile).changes ?? []) : [];
  const readme = path.join(bundle, "SYNTHETIC_README.txt");

  const files: Files = {
    meta: {
      tag: vdir, version, snapshot_id: metaRaw.snapshot_id, parent_snapshot_id: metaRaw.parent_snapshot_id ?? null,
      manifest_sha256: sha, dataset_id: ds.dataset_id ?? null, synthetic_notice: ds.synthetic_notice ?? null,
      readme: isFile(readme) ? fs.readFileSync(readme, "utf8") : "",
      metadata: metaRaw, changes,
      facility: { name: name || path.basename(path.resolve(bundle)), level: levelLabel([reg, path.join(bundle, "registry")], roomsCsv) },
    },
    rooms,
    assets,
    readings,
    swabs: buildSwabs(snap),
    air: buildAir(snap),
    photos: buildPhotos(snap, outDir),
    records: readJsonl(path.join(reg, "records.jsonl")),
    legacy_ids: legacyIds,
    documents: docs,
    coverage: {
      rooms: [...covRooms.values()], assets: [...covAssets.values()],
      blind_spots: readJson(path.join(snap, "coverage", "blind_spots.geojson")),
      summary: metaRaw.coverage_summary ?? null,
    },
    plan_grid: plan,
    trajectory: {
      points: traj.filter((_, i) => i % 8 === 0).map((r) => [fnum(r.x, 2), fnum(r.y, 2), fnum(r.z, 2)]),
      stations: [...stations.values()],
    },
    diff,
  };
  writeFiles(outDir, files);
  log(`${vdir}: building point cloud from ${pts.n.toLocaleString("en-GB")} points ...`);
  const dec = selectPoints(pts, voxelDownsample(pts, VOXEL_M));
  fs.writeFileSync(path.join(outDir, "points.bin"), buildPoints(dec, readings));
  const src = path.join(snap, "approvals.jsonl");
  fs.writeFileSync(path.join(outDir, "approvals.jsonl"), fs.existsSync(src) ? fs.readFileSync(src) : Buffer.alloc(0));
  const approvals = readJsonl(src);
  return {
    tag: vdir, version, outDir, files, pts: dec,
    status: approvals.length ? (approvals[approvals.length - 1].status ?? null) : (metaRaw.approval?.status ?? null),
    near: plan.near_m ?? [], planCodes: Uint8Array.from(plan.plan), doseCovered: Uint8Array.from(plan.dose_covered),
    covRooms, covAssets,
  };
}
