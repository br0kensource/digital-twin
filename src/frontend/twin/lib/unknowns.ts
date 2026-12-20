/* Coverage & unknowns — port of twin-mvp renderQuality(): legacy reconciliation and next-survey recommendations. */
import type { PrepAsset, PrepCoverage, PrepDocument, PrepLegacyId, PrepReading, PrepRecord, PrepRoom } from "../../../common/prepTypes";
import { fmtDose } from "./dose";
import { hotspots } from "./hotspots";

export type FindingKind = "duplicate_tag" | "unconfirmed_tag" | "unknown_reference" | "ga_absent" | "ga_offset";
export interface Finding { level: "bad" | "warn"; kind: FindingKind; tag: string; objectIds: string[]; offsetM?: number; text: string }

export const GA_OFFSET_LIMIT_M = 0.25;

export function legacyFindings(i: { legacyIds: PrepLegacyId[]; records: PrepRecord[]; documents: PrepDocument[]; assets: PrepAsset[]; version: number }): Finding[] {
  const f: Finding[] = [];
  const label = (id: string | null) => (id ? i.assets.find((a) => a.asset_id === id)?.code ?? id.slice(0, 8) : "a room");

  const byVal = new Map<string, PrepLegacyId[]>();
  for (const l of i.legacyIds) byVal.set(l.value, [...(byVal.get(l.value) ?? []), l]);
  for (const [v, ls] of byVal) {
    const ids = [...new Set(ls.map((l) => l.object_id))];
    if (ids.length > 1) f.push({ level: "bad", kind: "duplicate_tag", tag: v, objectIds: ids,
      text: `Legacy tag ${v} is mapped to ${ids.length} objects: ${ids.map((id) => `${label(id)} (${ls.find((l) => l.object_id === id)!.confidence})`).join(", ")}. Resolve before using tag-based records.` });
  }
  for (const l of i.legacyIds.filter((x) => x.confidence !== "confirmed"))
    f.push({ level: "warn", kind: "unconfirmed_tag", tag: l.value, objectIds: [l.object_id], text: `${l.value} (${l.scheme.replace("_", " ")}) on ${label(l.object_id)} is ${l.confidence}.` });

  const known = new Set(i.legacyIds.map((l) => l.value));
  for (const r of i.records) for (const ref of r.legacy_references ?? []) {
    if (!known.has(ref)) f.push({ level: "warn", kind: "unknown_reference", tag: ref, objectIds: [r.asset_id ?? r.room_id ?? ""].filter(Boolean),
      text: `Record (${r.kind}, ${r.date}) cites tag ${ref}, which is not in the legacy-ID register — linked to ${label(r.asset_id)} by position only.` });
  }

  const ga = i.documents.find((d) => d.kind === "ga" && d.georef);
  for (const it of ga?.georef?.items.filter((x) => x.kind === "asset") ?? []) {
    const a = i.assets.find((x) => x.asset_id === it.object_id);
    if (!a || !a.active) f.push({ level: "bad", kind: "ga_absent", tag: it.label, objectIds: it.object_id ? [it.object_id] : [],
      text: `GA drawing ${ga!["drawing_no/permit_no"]} still shows ${it.label}, which is not present in v${String(i.version).padStart(3, "0")}. Drawing is out of date.` });
    else if ((it.offset_m ?? 0) > GA_OFFSET_LIMIT_M) f.push({ level: "warn", kind: "ga_offset", tag: it.label, objectIds: [a.asset_id], offsetM: it.offset_m!,
      text: `GA position of ${it.label} is ${it.offset_m!.toFixed(2)} m from the LiDAR position of ${a.code}.` });
  }
  return f;
}

export function nextSurvey(i: { coverage: PrepCoverage; assets: PrepAsset[]; rooms: PrepRoom[]; readings: PrepReading[] }): string[] {
  const recs: string[] = [];
  const code = (id: string | null) => i.assets.find((a) => a.asset_id === id)?.code ?? i.rooms.find((r) => r.room_id === id)?.code ?? (id ?? "—").slice(0, 8);
  for (const a of i.coverage.assets.filter((x) => (x.surface_seen_pct ?? 100) < 50))
    recs.push(`Re-scan around ${code(a.asset_id)} (${(a.surface_seen_pct ?? 0).toFixed(0)}% of surface seen) — add a station on the occluded side.`);
  for (const c of i.coverage.rooms.filter((x) => (x.dose_covered_pct ?? 100) < 90))
    recs.push(`Extend dose survey in ${code(c.room_id)} (${(c.dose_covered_pct ?? 0).toFixed(0)}% of floor within reading range).`);
  const blind = i.coverage.summary?.blind_spot_area_m2 ?? 0;
  if (blind > 0) recs.push(`Investigate ${blind.toFixed(2)} m² of blind spots — candidate for a small tracked or aerial platform.`);
  for (const h of hotspots(i.readings)) if (!h.nuc) recs.push(`Dwell + spectrum at hotspot ${fmtDose(h.v)} µSv/h near ${h.asset_code ?? code(h.asset)} to identify nuclides.`);
  return recs;
}
