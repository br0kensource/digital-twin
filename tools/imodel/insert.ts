import type { SnapshotDb } from "@itwin/core-backend";
import type { Id64String } from "@itwin/core-bentley";
import { Code, type GeometricElement3dProps, type GeometryStreamProps } from "@itwin/core-common";
import { photoBlobName, TWIN_BLOB_NS, type PhotoKind } from "../../src/common/prepTypes";
import * as G from "./geometry";
import type { PrepSnapshot } from "./prep";
import type { CategoryName, TwinStructure } from "./structure";

const READING_SPHERE_R = 0.06;
const SWAB_SIZE = 0.12;
const PHOTO_FRUSTUM_M = 0.6;
const DOOR_HEIGHT_M = 2.0;
const GA_Z = 0.03;
const BLIND_Z = 0.02;

const isUuid = (s: string | null | undefined): s is string => !!s && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const fmtBq = (v: number | null) => (v == null ? "—" : v >= 100 ? Math.round(v).toString() : v >= 1 ? v.toFixed(1) : v.toPrecision(2));

/** Drop null/undefined values so absent bundle data stays unset rather than 0/"". */
function clean<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as T;
}

export interface InsertResult {
  counts: Record<string, number>;
  /** twin id (bundle UUID / photo id) → element id */
  ids: Map<string, Id64String>;
}

export function insertSnapshot(db: SnapshotDb, s: TwinStructure, p: PrepSnapshot): InsertResult {
  const counts: Record<string, number> = {};
  const ids = new Map<string, Id64String>();
  const insert = (
    cls: string, model: Id64String, cat: CategoryName, label: string, origin: [number, number, number],
    geom: GeometryStreamProps, props: Record<string, unknown>, twinId?: string, guid?: string | null,
  ): Id64String => {
    const el: GeometricElement3dProps & Record<string, unknown> = {
      classFullName: `DecomTwin:${cls}`,
      model,
      category: s.categories[cat],
      code: Code.createEmpty(),
      userLabel: label,
      placement: { origin: { x: origin[0], y: origin[1], z: origin[2] }, angles: {} },
      geom,
      ...clean(props),
    };
    if (isUuid(guid)) el.federationGuid = guid;
    const id = db.elements.insertElement(el);
    counts[cls] = (counts[cls] ?? 0) + 1;
    if (twinId) ids.set(twinId, id);
    return id;
  };

  const v = p.meta.version;
  const instruments = new Map(p.meta.metadata.instruments.map((i) => [i.id, i]));

  // ---- rooms
  for (const r of p.rooms) {
    insert("Room", s.roomsModelId, "Rooms", r.code, [r.x_min, r.y_min, r.z_min],
      G.roomGeom(r.x_max - r.x_min, r.y_max - r.y_min, r.z_max - r.z_min, s.roomVolumeSubCategoryId), {
        twinId: r.room_id, roomType: r.room_type, level: r.level, accessible: r.accessible,
        surfaceSeenPct: r.surface_seen_pct, planSeenPct: r.plan_seen_pct, doseCoveredPct: r.dose_covered_pct,
        ventZone: r.vent_zone, pressure_Pa: r.pressure_pa, maxDose_uSvh: r.max_dose, medianDose_uSvh: r.median_dose,
        ddTermId: r.dd_term_id, ndaDdId: r.nda_dd_id,
      }, r.room_id, r.room_id);
  }

  // ---- assets (present) and ghosts (removed before this snapshot)
  for (const a of p.assets) {
    const dims: [number, number, number] = [a.x_max - a.x_min, a.y_max - a.y_min, a.z_max - a.z_min];
    if (a.active) {
      insert("Asset", s.physicalModelId, "Assets", a.code, [a.x_min, a.y_min, a.z_min], G.boxGeom(...dims), {
        twinId: a.asset_id, assetType: a.asset_type, material: a.material,
        validFromVersion: a.valid_from_version, validToVersion: a.valid_to_version,
        surfaceSeenPct: a.surface_seen_pct, maxDoseNearby_uSvh: a.max_dose_nearby, gaOffset_m: a.ga_offset_m,
        legacyTags: a.legacy_tags || undefined, ddTermId: a.dd_term_id,
      }, a.asset_id, a.asset_id);
    } else if (a.valid_to_version !== null && a.valid_to_version <= v) {
      insert("RemovedAssetGhost", s.surveyModelId, "Removed assets", `${a.code} (removed v${a.valid_to_version})`,
        [a.x_min, a.y_min, a.z_min], G.boxGeom(...dims),
        { twinId: a.asset_id, assetCode: a.code, removedInVersion: a.valid_to_version }, a.asset_id, a.asset_id);
    }
  }

  // ---- dose readings
  for (const r of p.readings) {
    const ins = instruments.get(r.instrument);
    insert("DoseReading", s.surveyModelId, "Dose readings", `${r.v} µSv/h`, [r.x, r.y, r.z + r.h], G.sphereGeom(READING_SPHERE_R), {
      readingId: r.id, value_uSvh: r.v, uncertainty_uSvh_k1: r.u, timestamp: r.ts, detectorHeight_m: r.h,
      instrumentId: r.instrument, calibrationCert: ins?.calibration?.certificate, flags: r.flags, dwell: r.dwell,
      nuclides: r.nuc, idConfidence: r.conf, nearestAssetCode: r.asset_code, roomCode: r.room_code,
    }, r.id, r.id);
  }

  // ---- lab samples
  for (const sw of p.swabs) {
    insert("Swab", s.labModelId, "Swabs", `${sw.surface} swab ${sw.id.slice(0, 8)}`, [sw.x, sw.y, sw.z + 0.01], G.diamondGeom(SWAB_SIZE), {
      swabId: sw.id, surface: sw.surface, area_cm2: sw.area_cm2, lab: sw.lab,
      detectedSummary: sw.detected.length ? sw.detected.map((d) => `${d.nuc} ${fmtBq(d.Bq)} Bq`).join("; ") : "all below MDA",
      maxActivity_Bq: sw.detected.length ? Math.max(...sw.detected.map((d) => d.Bq ?? 0)) : 0,
    }, sw.id, sw.id);
  }
  for (const a of p.air) {
    const det = a.results.filter((x) => !x.below_mda);
    insert("AirSample", s.labModelId, "Air samples", a.sampler, [a.x - 0.075, a.y - 0.075, (a.z ?? 1.5) - 0.15], G.boxGeom(0.15, 0.15, 0.3), {
      sampleId: a.id, samplerId: a.sampler, type: a.type, volume_m3: a.volume_m3,
      detectedSummary: det.length ? det.map((d) => `${d.nuc} ${d.c} Bq/m³`).join("; ") : "all below MDA",
    }, a.id, a.id);
  }

  // ---- photo stations (frames stored as blobs)
  for (const ph of p.photos) {
    insert("PhotoStation", s.surveyModelId, "Photo stations", ph.id, [ph.x, ph.y, ph.z], G.frustumGeom(ph.yaw, ph.hfov, PHOTO_FRUSTUM_M), {
      photoId: ph.id, yaw_deg: ph.yaw, hfov_deg: ph.hfov, rgbFile: ph.rgb, gammaFile: ph.gamma, thermalFile: ph.thermal,
      assetTwinIds: ph.assets.join(";") || undefined,
    }, ph.id);
    for (const kind of ["rgb", "gamma", "thermal"] as PhotoKind[]) {
      const rel = ph[kind];
      if (rel) db.saveFileProperty({ namespace: TWIN_BLOB_NS, name: photoBlobName(ph.id, kind) }, undefined, p.readFile(rel));
    }
  }

  // ---- doors (inferred openings)
  const roomCode = new Map(p.rooms.map((r) => [r.room_id, r.code]));
  for (const d of p.plan_grid.doors) {
    const [x0, x1, y0, y1] = d.axis === "y" ? [d.from, d.to, d.lo, d.hi] : [d.lo, d.hi, d.from, d.to];
    const codes = d.rooms.map((r) => roomCode.get(r) ?? r.slice(0, 8));
    insert("DoorOpening", s.roomsModelId, "Doors", `Door ${codes.join("/")}`, [x0, y0, 0], G.boxGeom(x1 - x0, y1 - y0, DOOR_HEIGHT_M),
      { rooms: codes.join(", "), source: d.source });
  }

  // ---- overlays: GA drawing, blind spots, trajectory
  const ga = p.documents.find((d) => d.kind === "ga" && d.georef);
  for (const it of ga?.georef?.items ?? []) {
    insert("OverlayShape", s.surveyModelId, "GA overlay", it.label, [0, 0, 0], G.rectangleOutlineGeom(it.x_min, it.y_min, it.x_max, it.y_max, GA_Z),
      { kind: "ga", label: it.label, source: ga!["drawing_no/permit_no"] });
  }
  p.coverage.blind_spots.features.forEach((f, i) => {
    const polys: number[][][][] = f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates];
    insert("OverlayShape", s.roomsModelId, "Blind spots", `Blind spot ${i + 1}`, [0, 0, 0], G.polygonsGeom(polys.map((poly) => poly[0]), BLIND_Z),
      { kind: "blind_spot", label: `Blind spot ${i + 1}`, source: "coverage/blind_spots.geojson" });
  });
  if (p.trajectory.points.length > 1) {
    insert("OverlayShape", s.surveyModelId, "Trajectory", "Robot trajectory", [0, 0, 0], G.lineStringGeom(p.trajectory.points),
      { kind: "trajectory", label: `Robot trajectory ${p.meta.tag} (1:8)`, source: "trajectory.csv" });
  }
  for (const h of p.trajectory.history ?? []) {
    if (h.points.length < 2) continue;
    insert("OverlayShape", s.surveyModelId, "Trajectory", `Robot trajectory ${h.tag}`, [0, 0, 0], G.lineStringGeom(h.points),
      { kind: "trajectory", label: `Robot trajectory ${h.tag} (1:8)`, source: `${h.tag}/trajectory.csv` });
  }

  // ---- records & documents (information elements, no geometry) + RefersTo links
  const info = (cls: string, label: string, props: Record<string, unknown>, guid: string): Id64String => {
    const id = db.elements.insertElement({
      classFullName: `DecomTwin:${cls}`, model: s.recordsModelId, code: Code.createEmpty(), userLabel: label,
      ...clean(props), ...(isUuid(guid) ? { federationGuid: guid } : {}),
    } as any);
    counts[cls] = (counts[cls] ?? 0) + 1;
    ids.set(guid, id);
    return id;
  };
  const link = (sourceId: Id64String, target: string | null | undefined) => {
    const targetId = target ? ids.get(target) : undefined;
    if (!targetId) return;
    db.relationships.insertInstance({ classFullName: "DecomTwin:RefersTo", sourceId, targetId });
    counts.RefersTo = (counts.RefersTo ?? 0) + 1;
  };
  for (const r of p.records) {
    const id = info("LegacyRecord", r.title, {
      recordId: r.record_id, kind: r.kind, date: r.date, reliability: r.reliability,
      legacyReferences: (r.legacy_references ?? []).join(", ") || undefined, text: r.text,
    }, r.record_id);
    if (r.asset_id) link(id, r.asset_id);
    else link(id, r.room_id);
  }
  for (const d of p.documents) {
    const id = info("SurveyDocument", d["drawing_no/permit_no"], {
      docId: d.doc_id, docKind: d.kind, number: d["drawing_no/permit_no"], revision: d.revision, date: d.date, content: d.content,
    }, d.doc_id);
    for (const t of [...d.room_ids.split(";"), ...d.asset_ids.split(";")].filter(Boolean)) link(id, t);
  }
  return { counts, ids };
}
