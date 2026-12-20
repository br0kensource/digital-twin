import { IModelApp } from "@itwin/core-frontend";
import { useEffect, useState } from "react";
import { facilityLabel, photoBlobName, type PrepAsset, type PrepReading, type PrepRoom } from "../../../common/prepTypes";
import { queryRows } from "../loadTwinData";
import { contributingTags, coverageLine, tagList, viewStatus } from "../lib/aggregate";
import { fmtDose, fmtPrecise } from "../lib/dose";
import { doseStats, legacyRows, readingsNearBox } from "../lib/inspect";
import { LINKED_ITEMS_SQL } from "../lib/queries";
import type { TwinData, TwinState } from "../storeState";
import { StatusPill } from "../TwinRoute";
import { twinIpc, twinStore, useTwin } from "../TwinStore";

const pct = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(0)}%`);
const Bar = ({ v, color }: { v: number | null | undefined; color: string }) => (
  <div className="b12-bar-g"><i style={{ width: `${Math.max(0, Math.min(100, v ?? 0))}%`, background: color }} /></div>
);
const relPill = (r: string) => <span className={`b12-pill ${r === "confirmed" ? "ok" : r === "probable" ? "info" : "pend"}`}>{r || "unverified"}</span>;

/** Select (and zoom to) the element that represents a bundle twin id. */
export function selectTwin(twinId: string | null | undefined, zoom = true): void {
  const s = twinStore.state;
  const id = twinId ? s.ids?.byTwin.get(twinId) : undefined;
  if (!id || !s.iModel) return;
  s.iModel.selectionSet.replace(id);
  if (zoom) void IModelApp.viewManager.selectedView?.zoomToElements(id, { animateFrustumChange: true, marginPercent: { left: 0.3, right: 0.3, top: 0.3, bottom: 0.3 } });
}
const TwinLink = ({ id, label }: { id: string | null | undefined; label: string }) =>
  id ? <button className="b12-link" onClick={() => selectTwin(id)}>{label}</button> : <span>{label}</span>;

function DoseCard({ rs, title }: { rs: PrepReading[]; title: string }) {
  const s = doseStats(rs);
  if (!s) return <div className="b12-card warn"><b>No dose readings</b> — {title}. Treat as unknown; schedule a survey.</div>;
  return (
    <div className="b12-card">
      <div className="b12-stats">
        <div><div className="muted">Max measured</div><div className="big">{fmtDose(s.max)} <small>µSv/h</small></div></div>
        <div><div className="muted">Median</div><div className="big" style={{ fontSize: 16 }}>{fmtDose(s.median)}</div></div>
        <div><div className="muted">Readings</div><div className="big" style={{ fontSize: 16 }}>{s.n}</div></div>
      </div>
      <div className="note">{title}. Peak {fmtPrecise(s.top.v)} ± {fmtPrecise(s.top.u)} µSv/h (k=1) at ({s.top.x.toFixed(2)}, {s.top.y.toFixed(2)}) m. <TwinLink id={s.top.id} label="Open reading" /></div>
    </div>
  );
}

function LegacyTable({ data, objectId }: { data: TwinData; objectId: string }) {
  const rows = legacyRows(data.legacy_ids, objectId);
  if (!rows.length) return <div className="note">No legacy identifiers mapped.</div>;
  const code = (id: string) => data.assets.find((a) => a.asset_id === id)?.code ?? data.rooms.find((r) => r.room_id === id)?.code ?? id.slice(0, 8);
  return (
    <table><thead><tr><th>Scheme</th><th>Legacy value</th><th>Confidence</th></tr></thead><tbody>
      {rows.map((r) => (
        <tr key={r.scheme + r.value}>
          <td>{r.scheme.replace("_", " ")}</td>
          <td className="mono">{r.value} {r.duplicateOf.length > 0 && <span className="b12-pill bad" title={`Also mapped to ${r.duplicateOf.map(code).join(", ")}`}>duplicate</span>}</td>
          <td>{relPill(r.confidence)}</td>
        </tr>))}
    </tbody></table>
  );
}

function LinkedItems({ elementId }: { elementId: string }) {
  const iModel = useTwin((s) => s.iModel);
  const [rows, setRows] = useState<any[][] | undefined>();
  useEffect(() => {
    let live = true;
    setRows(undefined);
    if (iModel) void queryRows(iModel, LINKED_ITEMS_SQL, [elementId]).then((r) => live && setRows(r.sort((a, b) => String(a[6]).localeCompare(String(b[6])))));
    return () => { live = false; };
  }, [iModel, elementId]);
  if (!rows) return <div className="note">Loading linked records…</div>;
  const recs = rows.filter((r) => r[1] === "record"), docs = rows.filter((r) => r[1] === "document");
  return (
    <>
      <h4>Records ({recs.length}) <span className="muted">via dtw:RefersTo</span></h4>
      {recs.length ? (
        <table><thead><tr><th>Date</th><th>Kind</th><th>Reliability</th></tr></thead><tbody>
          {recs.map((r) => <tr key={r[0]} title={r[2]}><td className="mono">{r[4]}</td><td>{String(r[3]).replace("_", " ")}</td><td>{relPill(r[5])}</td></tr>)}
        </tbody></table>) : <div className="note">No linked records.</div>}
      {docs.length > 0 && (<><h4>Documents & permits ({docs.length})</h4>
        {docs.map((d) => <div className="b12-find" key={d[0]}><span className="ic">{d[3] === "ga" ? "▦" : "✎"}</span><div><b>{d[4]}</b> <span className="muted">{d[3]} · rev {d[5]} · {d[6]}</span></div></div>)}</>)}
    </>
  );
}

function Thumbs({ photoIds }: { photoIds: string[] }) {
  const iModel = useTwin((s) => s.iModel);
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    if (iModel) void Promise.all(photoIds.slice(0, 6).map(async (id) => {
      const bytes = await twinIpc.getTwinBlob(iModel.key, photoBlobName(id, "rgb"));
      if (!bytes) return undefined;
      const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/jpeg" }));
      made.push(u);
      return u;
    })).then((u) => live && setUrls(u.filter((x): x is string => !!x)));
    return () => { live = false; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [iModel, photoIds.join(",")]);
  if (!photoIds.length) return null;
  return <><h4>Photos ({photoIds.length})</h4><div className="b12-thumbs">{urls.map((u, i) => <img key={u} src={u} alt={photoIds[i]} title={photoIds[i]} />)}</div></>;
}

/** Approval status of what is on screen (an aggregate is only as approved as every survey in it). */
function shownStatus(s: TwinState) {
  return s.current ? viewStatus(s.current, s.view, s.snapshots, s.data?.meta).status : undefined;
}

/** Status pill of the survey a record came from (aggregate view). */
function SurveyPill({ s, tag }: { s: TwinState; tag: string }) {
  const st = s.snapshots.find((x) => x.tag === tag)?.status;
  return <>{tag} {st && <StatusPill status={st} />}</>;
}

function Provenance({ s }: { s: TwinState }) {
  const m = s.data!.meta;
  const drm = m.metadata.instruments.find((i) => i.kind === "dose_rate_meter");
  const st = shownStatus(s);
  return (
    <div className="b12-card"><h4 style={{ marginTop: 0 }}>Provenance</h4><div className="b12-kv">
      {m.aggregate
        ? <><div className="k">Aggregate</div><div className="v">through {m.tag} {st && <StatusPill status={st} />}</div>
          <div className="k">Surveys used</div><div className="v mono" title={m.aggregate.rule}>{tagList(contributingTags(m.aggregate), 6)}</div>
          {m.aggregate.excluded.length > 0 && <><div className="k">Left out</div><div className="v">{m.aggregate.excluded.map((e) => `${e.tag} (${e.reason})`).join(", ")}</div></>}
          <div className="k">Merge rule</div><div className="v">{m.aggregate.rule}</div></>
        : <><div className="k">Snapshot</div><div className="v">{m.tag} {st && <StatusPill status={st} />}</div></>}
      <div className="k">{m.aggregate ? "Latest survey" : "Survey"}</div><div className="v mono">{m.metadata.survey_id.slice(0, 8)} · {m.metadata.measured_start.slice(0, 16).replace("T", " ")}</div>
      <div className="k">Platform</div><div className="v">{m.metadata.source.platform} · {m.metadata.source.operator}</div>
      <div className="k">Dose instrument</div><div className="v">{drm?.id} ({drm?.model}), cal. {drm?.calibration?.certificate} due {drm?.calibration?.due}</div>
    </div></div>
  );
}

function RoomView({ s, r }: { s: TwinState; r: PrepRoom }) {
  const d = s.data!;
  const assets = d.assets.filter((a) => a.room_id === r.room_id);
  return (<>
    <div className="b12-card"><div className="hdr"><div><div className="name">{r.code}</div><div className="muted">{r.room_type.replace("_", " ")} · level {r.level}</div></div>
      <span className={`b12-pill ${r.accessible ? "ok" : "bad"}`}>{r.accessible ? "accessible" : "inaccessible"}</span></div>
      <div className="b12-kv"><div className="k">Twin ID</div><div className="v mono">{r.room_id}</div>
        <div className="k">Extent</div><div className="v mono">{(r.x_max - r.x_min).toFixed(1)} × {(r.y_max - r.y_min).toFixed(1)} × {(r.z_max - r.z_min).toFixed(1)} m</div>
        <div className="k">Dictionary term</div><div className="v">{r.dd_term_id ?? "—"} · NDA DD: {r.nda_dd_id ?? "not assigned"}</div>
        {r.vent_zone && <><div className="k">Ventilation</div><div className="v">zone {r.vent_zone} · {r.pressure_pa} Pa</div></>}</div></div>
    <DoseCard rs={d.readings.filter((x) => x.room === r.room_id)} title="Robot dose readings in this room" />
    <div className="b12-card"><h4 style={{ marginTop: 0 }}>Coverage</h4><div className="b12-kv">
      {r.last_surveyed !== undefined && <><div className="k">From survey</div><div className="v">{r.last_surveyed ? <SurveyPill s={s} tag={r.last_surveyed} /> : "never surveyed"}</div></>}
      <div className="k">Surface seen</div><div className="v">{pct(r.surface_seen_pct)}<Bar v={r.surface_seen_pct} color="#38bdf8" /></div>
      <div className="k">Floor plan seen</div><div className="v">{pct(r.plan_seen_pct)}<Bar v={r.plan_seen_pct} color="#2dd4bf" /></div>
      <div className="k">Dose covered</div><div className="v">{pct(r.dose_covered_pct)}<Bar v={r.dose_covered_pct} color="#f0c850" /></div></div></div>
    <h4>Assets ({assets.length})</h4>
    {assets.map((a) => <div className="b12-find" key={a.asset_id}><span className="ic">▣</span><div><TwinLink id={a.asset_id} label={a.code} /> <span className="muted">{a.asset_type}</span>{!a.active && <span className="b12-pill bad"> removed</span>}</div></div>)}
    <h4>Legacy identifiers</h4><LegacyTable data={d} objectId={r.room_id} />
    <LinkedItems elementId={s.selection!.elementId} />
    <Thumbs photoIds={d.photos.filter((p) => p.room === r.room_id).map((p) => p.id)} />
    <Provenance s={s} />
  </>);
}

function AssetView({ s, a }: { s: TwinState; a: PrepAsset }) {
  const d = s.data!;
  const removed = !a.active;
  const room = d.rooms.find((r) => r.room_id === a.room_id);
  const ga = d.documents.find((x) => x.kind === "ga")?.georef?.items.find((i) => i.object_id === a.asset_id);
  return (<>
    <div className={`b12-card ${removed ? "bad" : ""}`}><div className="hdr"><div><div className="name">{a.code}</div>
      <div className="muted">{a.asset_type.replace("_", " ")} · {a.material} · in <TwinLink id={a.room_id} label={room?.code ?? a.room_id.slice(0, 8)} /></div></div>
      {removed ? <span className="b12-pill bad">removed v{a.valid_to_version}</span> : <span className="b12-pill ok">present</span>}</div>
      <div className="b12-kv"><div className="k">Twin ID</div><div className="v mono">{a.asset_id}</div>
        <div className="k">Centroid</div><div className="v mono">{a.centroid_x.toFixed(2)}, {a.centroid_y.toFixed(2)}, {a.centroid_z.toFixed(2)} m</div>
        <div className="k">Valid</div><div className="v">v{a.valid_from_version} → {a.valid_to_version ? `v${a.valid_to_version} (excl.)` : "current"}</div>
        <div className="k">Dictionary term</div><div className="v">{a.dd_term_id ?? "—"}</div>
        <div className="k">Surface seen</div><div className="v">{pct(a.surface_seen_pct)} {a.surface_seen_pct != null && a.surface_seen_pct < 50 && <span className="b12-pill pend">re-survey</span>}<Bar v={a.surface_seen_pct} color="#38bdf8" /></div></div></div>
    {removed
      ? <div className="b12-card"><div className="note">Not present in this snapshot (removed in v{a.valid_to_version}). Records and permits below still refer to it.</div></div>
      : <DoseCard rs={readingsNearBox(d.readings, a, 1.0)} title="Readings within 1 m of the asset" />}
    {ga?.offset_m != null && (
      <div className={`b12-card ${ga.offset_m > 0.25 ? "warn" : ""}`}><b>Legacy GA drawing</b> <span className="b12-chip">{ga.label}</span>
        <div className="note">Drawn position differs from LiDAR by <b>{ga.offset_m.toFixed(2)} m</b>{ga.offset_m > 0.25 ? " — drawing is out of date; trust the survey." : " — consistent with survey."}</div></div>)}
    <h4>Legacy identifiers</h4><LegacyTable data={d} objectId={a.asset_id} />
    <LinkedItems elementId={s.selection!.elementId} />
    <Thumbs photoIds={d.photos.filter((p) => p.assets.includes(a.asset_id)).map((p) => p.id)} />
    <Provenance s={s} />
  </>);
}

function ReadingView({ s, r }: { s: TwinState; r: PrepReading }) {
  const ins = s.data!.meta.metadata.instruments.find((i) => i.id === r.instrument);
  return (<>
    <div className="b12-card"><div className="hdr"><div><div className="muted">Dose-rate reading (measured)</div>
      <div className="big">{fmtPrecise(r.v)} µSv/h</div>
      <div className="muted">± {fmtPrecise(r.u)} µSv/h (k=1)</div></div>{r.dwell && <span className="b12-pill info">dwell + spectrum</span>}</div>
      <div className="b12-kv"><div className="k">Reading ID</div><div className="v mono">{r.id}</div>
        {r.src && <><div className="k">Survey</div><div className="v"><SurveyPill s={s} tag={r.src} /></div></>}
        <div className="k">Time</div><div className="v mono">{r.ts} (t={r.t}s)</div>
        <div className="k">Position</div><div className="v mono">{r.x.toFixed(2)}, {r.y.toFixed(2)}, {r.z.toFixed(2)} m · detector {r.h} m above floor</div>
        <div className="k">Room</div><div className="v"><TwinLink id={r.room} label={r.room_code ?? "—"} /></div>
        <div className="k">Nearest asset</div><div className="v"><TwinLink id={r.asset} label={r.asset_code ?? "—"} /></div>
        <div className="k">Flags</div><div className="v">{r.flags ?? "none"}</div>
        {r.nuc && <><div className="k">Nuclides</div><div className="v">{r.nuc} · confidence {r.conf}</div></>}
        <div className="k">Instrument</div><div className="v">{r.instrument} · {ins?.model} · cert {ins?.calibration?.certificate}</div></div></div>
    <Provenance s={s} />
  </>);
}

function Summary({ s }: { s: TwinState }) {
  const d = s.data!;
  const top = d.readings.reduce((a, b) => (a.v >= b.v ? a : b));
  const cs = d.meta.metadata.coverage_summary;
  const agg = d.meta.aggregate, st = shownStatus(s);
  return (<>
    <div className="b12-card"><div className="hdr"><div><div className="name">Facility {facilityLabel(d.meta)}</div>
      <div className="muted">{d.rooms.length} rooms · {d.assets.filter((a) => a.active).length} active assets · {agg ? `aggregate of ${contributingTags(agg).length} surveys through ${d.meta.tag}` : `snapshot ${d.meta.tag}`}</div></div>{st && <StatusPill status={st} />}</div>
      <div className="b12-kv"><div className="k">Peak dose rate</div><div className="v"><b>{fmtPrecise(top.v)} µSv/h</b> near <TwinLink id={top.asset} label={top.asset_code ?? "—"} /> (<TwinLink id={top.id} label="reading" />{top.src ? `, survey ${top.src}` : ""})</div>
        <div className="k">Coverage</div><div className="v">{coverageLine(cs)}</div>
        <div className="k">Rooms surveyed</div><div className="v">{cs.rooms_surveyed} / {d.rooms.length}</div>
        <div className="k">Changes</div><div className="v">{d.meta.changes.length ? d.meta.changes.map((c) => <span key={c.record_id} className="b12-chip">{c.operation}</span>) : d.meta.parent_snapshot_id ? "none" : "none (baseline)"}</div></div></div>
    <div className="note">Select a room, asset or dose reading (in the view, the tree or a link here) to see measured dose, coverage, legacy IDs, linked records and permits, photos and provenance.</div>
    <Provenance s={s} />
  </>);
}

export function InspectorWidget() {
  const s = useTwin((x) => x);
  let body: React.ReactNode;
  if (!s.data || !s.ids) body = <div className="note">Loading snapshot…</div>;
  else if (!s.selection) body = <Summary s={s} />;
  else {
    const { kind, twinId } = s.selection;
    const d = s.data;
    const room = kind === "room" ? d.rooms.find((r) => r.room_id === twinId) : undefined;
    const asset = kind === "asset" || kind === "ghost" ? d.assets.find((a) => a.asset_id === twinId) : undefined;
    const reading = kind === "reading" ? d.readings.find((r) => r.id === twinId) : undefined;
    if (room) body = <RoomView s={s} r={room} />;
    else if (asset) body = <AssetView s={s} a={asset} />;
    else if (reading) body = <ReadingView s={s} r={reading} />;
    else body = <><div className="b12-card"><div className="muted">Selected element</div><div className="name">{kind}</div><div className="note">Not in this snapshot's twin register — see the property grid for details.</div></div><Provenance s={s} /></>;
  }
  return <div className="b12-w b12-inspector">{body}</div>;
}
