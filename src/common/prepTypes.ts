/*
 * Types of the prep/<tag>/*.json files written by prep/prep_bundle.py.
 * The same JSON text is stored verbatim in each .bim as a file property
 * (namespace TWIN_NS, name = file stem), so builder, backend, frontend and tests share one shape.
 */

export const TWIN_NS = "DecomTwin";
export const TWIN_BLOB_NS = "DecomTwinBlob";
export const POINTS_BLOB = "points";
export type PhotoKind = "rgb" | "gamma" | "thermal";
export const photoBlobName = (id: string, kind: PhotoKind) => `photo:${id}:${kind}`;

export const TWIN_JSON_NAMES = [
  "meta", "rooms", "assets", "readings", "swabs", "air", "photos", "records",
  "legacy_ids", "documents", "coverage", "plan_grid", "diff", "trajectory",
] as const;
export type TwinJsonName = (typeof TWIN_JSON_NAMES)[number];

export interface Box3 { x_min: number; y_min: number; z_min: number; x_max: number; y_max: number; z_max: number }

export interface Instrument {
  id: string;
  kind: string;
  model?: string;
  calibration?: { certificate: string; date: string; due: string; factor?: number };
  [k: string]: unknown;
}

export interface PrepChange {
  asset_id: string | null;
  room_id: string | null;
  date: string;
  operation: string;
  params: { factor?: number; [k: string]: unknown };
  record_id: string;
  reliability: string;
  target: string;
  title: string;
  text: string;
}

export interface PrepMeta {
  tag: string;
  version: number;
  snapshot_id: string;
  parent_snapshot_id: string | null;
  manifest_sha256: string;
  dataset_id: string;
  synthetic_notice: string;
  readme: string;
  metadata: {
    survey_id: string;
    measured_start: string;
    measured_end: string;
    ingested_at: string;
    responsible_person: string;
    source: { type: string; platform: string; operator: string };
    access: { classification: string; rights: string };
    approval: { status: string; reviewer: string | null; reviewed_at: string | null };
    coverage_summary: CoverageSummary;
    counts: { points: number; dose_readings: number; photos: number; poses: number };
    instruments: Instrument[];
    coordinate_reference: { type: string; axes: string; units: string; srid: number };
    [k: string]: unknown;
  };
  changes: PrepChange[];
  /** Present only in an aggregate (<tag>_agg): which surveys it combines and how. */
  aggregate?: AggregateInfo;
  /** Display name and level label from prep (absent in prep output older than the --name option). */
  facility?: { name: string; level: string | null };
}

/** Coverage summary. In an aggregate, surface_seen_pct is null (per-survey surface coverage can't be combined) and floor_seen_pct is set. */
export interface CoverageSummary {
  surface_seen_pct: number | null;
  floor_seen_pct?: number;
  blind_spot_area_m2: number;
  rooms_surveyed: number;
  rooms_inaccessible: number;
}

export interface AggregateSource {
  tag: string;
  version: number;
  /** Approval status when the aggregate was built (the app re-checks the live status). */
  status: string | null;
  readings: number;
  points: number;
  dose_cells: number;
  swabs?: number;
  air?: number;
  photos?: number;
}
export interface AggregateInfo {
  /** Tag of the latest survey included (the aggregate's own snapshot). */
  through: string;
  /** Plain-language merge rule, shown in the app. */
  rule: string;
  /** Every survey considered, oldest first, with what it still contributes. */
  sources: AggregateSource[];
  excluded: { tag: string; reason: string }[];
}

/** "B12 · Level G" style label for UI and iModel names. */
export function facilityLabel(meta: Pick<PrepMeta, "facility">, sep = " · "): string {
  const f = meta.facility;
  if (!f) return "Unnamed facility";
  return f.level ? `${f.name}${sep}Level ${f.level}` : f.name;
}

export interface PrepRoom extends Box3 {
  room_id: string;
  idx: number;
  code: string;
  room_type: string;
  level: string;
  accessible: boolean;
  surface_seen_pct: number | null;
  plan_seen_pct: number | null;
  dose_covered_pct: number | null;
  vent_zone: string | null;
  pressure_pa: number | null;
  max_dose: number | null;
  median_dose: number | null;
  n_readings: number;
  dd_term_id: string | null;
  nda_dd_id: string | null;
  /** Aggregate only: the survey this room's coverage figures come from (null = never surveyed). */
  last_surveyed?: string | null;
}

export interface PrepAsset extends Box3 {
  asset_id: string;
  idx: number;
  code: string;
  room_id: string;
  asset_type: string;
  material: string;
  centroid_x: number;
  centroid_y: number;
  centroid_z: number;
  valid_from_version: number;
  valid_to_version: number | null;
  active: boolean;
  surface_seen_pct: number | null;
  max_dose_nearby: number | null;
  ga_offset_m: number | null;
  legacy_tags: string;
  dd_term_id: string | null;
}

export interface PrepReading {
  id: string;
  t: number;
  ts: string;
  x: number;
  y: number;
  z: number;
  h: number;
  instrument: string;
  v: number;
  u: number;
  room: string | null;
  asset: string | null;
  room_code: string | null;
  asset_code: string | null;
  flags: string | null;
  dwell: boolean;
  nuc: string | null;
  conf: string | null;
  /** Aggregate only: survey tag the reading comes from. */
  src?: string;
}

export interface PrepSwab {
  id: string;
  x: number;
  y: number;
  z: number;
  surface: string;
  room: string | null;
  asset: string | null;
  area_cm2: number;
  lab: string;
  sampled: string;
  results: { nuc: string; Bq: number | null; mda: number | null; below_mda: boolean }[];
  detected: { nuc: string; Bq: number | null; mda: number | null; below_mda: boolean }[];
  max_Bq_cm2: number;
  src?: string;
}

export interface PrepAir {
  id: string;
  sampler: string;
  type: string;
  room: string | null;
  x: number;
  y: number;
  z: number;
  volume_m3: number;
  results: { nuc: string; c: number | null; mda: number | null; below_mda: boolean }[];
  src?: string;
}

export interface PrepPhoto {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hfov: number;
  room: string | null;
  assets: string[];
  rgb?: string;
  gamma?: string;
  thermal?: string;
  src?: string;
}

export interface PrepRecord {
  record_id: string;
  asset_id: string | null;
  room_id: string | null;
  date: string;
  kind: string;
  legacy_references: string[];
  reliability: string;
  text: string;
  title: string;
}

export interface PrepLegacyId {
  object_id: string;
  object_kind: string;
  scheme: string;
  value: string;
  source_record_id: string;
  confidence: string;
  nda_dd_id: string;
}

export interface GaCandidate { object_id: string; kind: string; tag_confidence: string; offset_m: number | null }
export interface GaItem {
  label: string;
  x_min: number;
  x_max: number;
  y_min: number;
  y_max: number;
  object_id: string | null;
  kind: string | null;
  tag_confidence: string | null;
  offset_m: number | null;
  candidates: GaCandidate[];
}

export interface PrepDocument {
  doc_id: string;
  kind: string; // "ga" | "permit"
  title: string;
  "drawing_no/permit_no": string;
  revision: string;
  date: string;
  room_ids: string;
  asset_ids: string;
  legacy_refs: string;
  file: string;
  format: string;
  valid_from_version: number;
  valid_to_version: number | null;
  content?: string;
  companion?: { scope?: string; hazards?: { estimated_dose_uSvh?: number }; [k: string]: unknown };
  georef?: { scale: [number, number]; offset: [number, number]; fit_residual_m: number; items: GaItem[] } | null;
}

export interface CoverageRoom { room_id: string; surveyed: boolean; surface_seen_pct: number | null; plan_seen_pct: number | null; dose_covered_pct: number | null }
export interface CoverageAsset { asset_id: string; surface_seen_pct: number | null }
export interface GeoJsonFeature { type: "Feature"; properties: Record<string, unknown>; geometry: { type: "Polygon" | "MultiPolygon"; coordinates: any } }
export interface PrepCoverage {
  rooms: CoverageRoom[];
  assets: CoverageAsset[];
  blind_spots: { type: "FeatureCollection"; features: GeoJsonFeature[] };
  summary: CoverageSummary;
}

export interface Door { rooms: [string, string]; axis: "x" | "y"; from: number; to: number; lo: number; hi: number; source: string }

export interface PlanGridJson {
  origin: [number, number];
  cell: number;
  w: number;
  h: number;
  codes: Record<string, string>;
  plan: number[];
  walk: number[];
  dose_covered: number[];
  /** Aggregate only: version of the survey whose readings cover each cell (0 = none). */
  owner?: number[];
  dose: number[];
  near_m: number[];
  doors: Door[];
}

export interface PrepTrajectory {
  points: [number, number, number][];
  stations: { id: string; x: number; y: number }[];
  /** Aggregate only: earlier surveys' robot paths. */
  history?: { tag: string; points: [number, number, number][] }[];
}

export interface DiffCell { x: number; y: number; a: number; b: number; delta: number; ratio: number; sig: boolean; room: string | null }
export interface PrepDiff {
  id: string;
  from_version: number;
  to_version: number;
  assets: { added: string[]; moved: string[]; removed: string[] };
  changes_applied: PrepChange[];
  /** only_in_first / only_in_second: room ids surveyed in just one of the two (present in newer bundles). */
  coverage: { newly_blind: number; newly_seen: number; only_in_first?: string[]; only_in_second?: string[]; rooms_surveyed_first_time?: string[] };
  dose: { cells_compared: number; significant: number; rooms: Record<string, { cells: number; significant: number }> };
  geometry: { appeared: number; disappeared: number; unknown: number };
  cells: DiffCell[];
  changed_voxels: [number, number, number][];
}

export interface TwinJsonMap {
  meta: PrepMeta;
  rooms: PrepRoom[];
  assets: PrepAsset[];
  readings: PrepReading[];
  swabs: PrepSwab[];
  air: PrepAir[];
  photos: PrepPhoto[];
  records: PrepRecord[];
  legacy_ids: PrepLegacyId[];
  documents: PrepDocument[];
  coverage: PrepCoverage;
  plan_grid: PlanGridJson;
  diff: PrepDiff | null;
  trajectory: PrepTrajectory;
}
