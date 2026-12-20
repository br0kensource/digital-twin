import { coverageLine } from "../lib/aggregate";
import { legacyFindings, nextSurvey } from "../lib/unknowns";
import { twinStore, useTwin } from "../TwinStore";
import { selectTwin } from "./InspectorWidget";

const pct = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(0)}%`);
const Bar = ({ v, color }: { v: number | null | undefined; color: string }) => (
  <div className="b12-bar-g"><i style={{ width: `${Math.max(0, Math.min(100, v ?? 0))}%`, background: color }} /></div>
);

export function UnknownsWidget() {
  const data = useTwin((s) => s.data);
  const layers = useTwin((s) => s.layers);
  if (!data) return <div className="b12-w">Loading…</div>;
  const findings = legacyFindings({ legacyIds: data.legacy_ids, records: data.records, documents: data.documents, assets: data.assets, version: data.meta.version });
  const recs = nextSurvey({ coverage: data.coverage, assets: data.assets, rooms: data.rooms, readings: data.readings });
  const cs = data.coverage.summary;
  const unverified = data.records.filter((r) => r.reliability !== "confirmed").length;
  const toggle = (k: "coverageMap" | "gaOverlay") => twinStore.setState((s) => ({ layers: { ...s.layers, [k]: !s.layers[k] } }));
  return (
    <div className="b12-w b12-unknowns">
      <div className="b12-card">
        <b>Coverage &amp; unknowns</b>
        <div className="note">What the twin does <i>not</i> know matters as much as what it does. <b>{coverageLine(cs)}</b>.{data.meta.aggregate && <> Room figures come from the latest survey of each room.</>}</div>
        <table style={{ marginTop: 6 }}><thead><tr><th>Room</th><th>Surface</th><th>Floor</th><th>Dose</th></tr></thead><tbody>
          {data.coverage.rooms.map((c) => {
            const r = data.rooms.find((x) => x.room_id === c.room_id);
            return (<tr key={c.room_id}><td><button className="b12-link" onClick={() => selectTwin(c.room_id)}>{r?.code ?? c.room_id.slice(0, 8)}</button></td>
              <td>{pct(c.surface_seen_pct)}<Bar v={c.surface_seen_pct} color="#38bdf8" /></td>
              <td>{pct(c.plan_seen_pct)}<Bar v={c.plan_seen_pct} color="#2dd4bf" /></td>
              <td>{pct(c.dose_covered_pct)}<Bar v={c.dose_covered_pct} color="#f0c850" /></td></tr>);
          })}
        </tbody></table>
        <div className="b12-row" style={{ marginTop: 6 }}><button className="b12-btn" onClick={() => toggle("coverageMap")}>{layers.coverageMap ? "Show dose field" : "Show coverage map"}</button></div>
      </div>
      <div className="b12-card"><h4 style={{ marginTop: 0 }}>Recommended next survey</h4>
        {recs.length ? recs.map((r) => <div className="b12-find" key={r}><span className="ic">→</span><div>{r}</div></div>) : <div className="note">Nothing outstanding.</div>}
      </div>
      <div className="b12-card"><h4 style={{ marginTop: 0 }}>Legacy record reconciliation <span className={`b12-pill ${findings.some((x) => x.level === "bad") ? "bad" : "pend"}`}>{findings.length} findings</span></h4>
        <div className="note">{unverified} of {data.records.length} historical records are unverified. Findings come from cross-checking legacy IDs, records and the georeferenced GA drawing against the survey.</div>
        {findings.map((f, i) => (
          <div className="b12-find" key={i}><span className={`ic ${f.level}`}>{f.kind.startsWith("ga") ? "▦" : f.level === "bad" ? "⚠" : "?"}</span>
            <div>{f.text} {f.objectIds[0] && <button className="b12-link" onClick={() => selectTwin(f.objectIds[0])}>show</button>}</div></div>
        ))}
        <div className="b12-row" style={{ marginTop: 6 }}><button className="b12-btn" onClick={() => toggle("gaOverlay")}>{layers.gaOverlay ? "Hide" : "Overlay"} GA drawing</button></div>
      </div>
    </div>
  );
}
