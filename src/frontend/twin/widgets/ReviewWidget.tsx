import { useCallback, useEffect, useState } from "react";
import type { ApprovalLog } from "../../../common/TwinIpc";
import { calibrationRows, canApprove, diffSummary, REVIEW_CHECKS } from "../lib/review";
import { StatusPill } from "../TwinRoute";
import { twinIpc, twinStore, useTwin } from "../TwinStore";
import { selectTwin } from "./InspectorWidget";

const relPill = (r: string) => <span className={`b12-pill ${r === "confirmed" ? "ok" : r === "probable" ? "info" : "pend"}`}>{r}</span>;

export function ReviewWidget() {
  const data = useTwin((s) => s.data);
  const current = useTwin((s) => s.current);
  const showChanges = useTwin((s) => s.layers.changes);
  const [log, setLog] = useState<ApprovalLog | undefined>();
  const [reviewer, setReviewer] = useState("");
  const [checks, setChecks] = useState([false, false, false, false]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const reload = useCallback(async () => {
    if (!current) return;
    try { setLog(await twinIpc.readApprovals(current.tag)); } catch (e) { setLog(undefined); setError(String((e as Error).message ?? e)); }
  }, [current?.tag]);
  useEffect(() => { setError(undefined); setChecks([false, false, false, false]); setComment(""); void reload(); }, [reload]);

  if (!data || !current) return <div className="b12-w">Loading…</div>;
  const m = data.meta, md = m.metadata;
  const diff = diffSummary(data.diff, data.rooms);
  const cal = calibrationRows(m);
  const allIn = cal.every((c) => c.inDate !== false);
  const label = (id: string | null) => data.assets.find((a) => a.asset_id === id)?.code ?? data.rooms.find((r) => r.room_id === id)?.code ?? (id ?? "").slice(0, 8);

  const decide = async (status: "approved" | "rejected") => {
    setBusy(true); setError(undefined);
    try {
      setLog(await twinIpc.appendApproval(current.tag, { status, reviewer, comment }));
      await twinStore.refreshSnapshots();
    } catch (e) {
      setError(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""));
    } finally { setBusy(false); }
  };

  return (
    <div className="b12-w b12-review">
      {m.aggregate && <div className="note" style={{ marginBottom: 6 }}>Aggregate view: sign-off here applies to survey <b>{m.tag}</b> only. The aggregate has no approval of its own; it counts as approved only when every survey in it is.</div>}
      <div className="b12-card"><div className="hdr"><div><div className="name">Snapshot {m.tag}</div><div className="muted mono">{m.snapshot_id}</div></div><StatusPill status={current.status} /></div>
        <div className="b12-kv">
          <div className="k">Parent</div><div className="v mono">{m.parent_snapshot_id ? m.parent_snapshot_id.slice(0, 8) : "— (baseline)"}</div>
          <div className="k">Measured</div><div className="v mono">{md.measured_start.slice(0, 19)} → {md.measured_end.slice(11, 19)}</div>
          <div className="k">Ingested</div><div className="v mono">{md.ingested_at.slice(0, 19)}</div>
          <div className="k">Source</div><div className="v">{md.source.type} · {md.source.platform} · {md.source.operator}</div>
          <div className="k">Responsible</div><div className="v">{md.responsible_person}</div>
          <div className="k">Classification</div><div className="v">{md.access.classification} · {md.access.rights}</div>
          <div className="k">Manifest</div><div className="v mono" style={{ fontSize: 10.5 }}>{m.manifest_sha256}</div>
        </div></div>

      {diff ? (
        <div className="b12-card"><h4 style={{ marginTop: 0 }}>What changed since v{String(data.diff!.from_version).padStart(3, "0")}</h4>
          {diff.changes.map((c) => (
            <div className="b12-find" key={c.recordId}><span className="ic">Δ</span><div><b>{c.operation}</b>{" "}
              <button className="b12-link" onClick={() => selectTwin(c.assetId ?? c.roomId)}>{label(c.assetId ?? c.roomId)}</button>
              {c.factor != null && <> · factor {c.factor}</>}<div className="note">{c.date} · record {c.recordId.slice(0, 8)} · {relPill(c.reliability)}</div></div></div>
          ))}
          <div className="b12-kv">
            <div className="k">Assets</div><div className="v">{diff.removed} removed · {diff.added} added · {diff.moved} moved</div>
            <div className="k">Geometry</div><div className="v">{diff.voxels.disappeared} voxels disappeared · {diff.voxels.appeared} appeared · {diff.voxels.unknown} unknown</div>
            <div className="k">Coverage</div><div className="v">{diff.newlySeen} newly seen · {diff.newlyBlind} newly blind</div>
            <div className="k">Dose cells</div><div className="v b12-diff-cells">{diff.significant} of {diff.compared} changed significantly</div>
          </div>
          <table style={{ marginTop: 6 }}><thead><tr><th>Room</th><th className="num">Significant cells</th></tr></thead><tbody>
            {diff.byRoom.map((r) => <tr key={r.room}><td>{r.roomId ? <button className="b12-link" onClick={() => selectTwin(r.roomId)}>{r.room}</button> : <span className="muted">{r.room}</span>}</td><td className="num">{r.significant}/{r.cells}</td></tr>)}
          </tbody></table>
          <div className="b12-row" style={{ marginTop: 6 }}>
            <button className="b12-btn" onClick={() => twinStore.setState((s) => ({ layers: { ...s.layers, changes: !s.layers.changes } }))}>{showChanges ? "Hide changes" : "Show changes"}</button>
          </div>
          <div className="note">Check: dose changes in a room with no recorded change are anomalies to explain before approval.</div>
        </div>
      ) : <div className="b12-card"><div className="note">Baseline snapshot — no parent to compare against.</div></div>}

      <div className="b12-card"><h4 style={{ marginTop: 0 }}>Instruments &amp; calibration</h4>
        <table><tbody>{cal.map((c) => (
          <tr key={c.id}><td>{c.id}<div className="note">{c.kind.replace(/_/g, " ")}</div></td>
            <td>{c.certificate ? <>{c.certificate}<div className="note">{c.date} → {c.due}</div></> : <span className="muted">n/a</span>}</td>
            <td>{c.inDate === null ? null : c.inDate ? <span className="b12-pill ok">in date</span> : <span className="b12-pill bad">expired</span>}</td></tr>
        ))}</tbody></table></div>

      <div className="b12-card b12-approval-log"><h4 style={{ marginTop: 0 }}>Approval log{" "}
        {log && <span className={`b12-pill ${log.chainOk ? "ok" : "bad"}`}>{log.chainOk ? "hash chain verified" : "chain broken"}</span>}</h4>
        {log?.entries.length ? log.entries.map((e, i) => (
          <div className="b12-find" key={log.lineHashes[i]}><span className="ic">{e.status === "approved" ? "✔" : "✖"}</span>
            <div><b>{e.status}</b> by {e.reviewer} <span className="muted">{e.at}</span>{e.comment && <div className="note">“{e.comment}”</div>}
              <div className="note mono" style={{ fontSize: 10.5 }}>entry {log.lineHashes[i]}</div></div></div>
        )) : <div className="note">No review entries yet.</div>}
        <div className="note">Stored beside the snapshot in bundle/snapshots/{current.tag}/approvals.jsonl — never inside the immutable .bim.</div>
      </div>

      {current.status === "pending_review" && (
        log?.writable && log.chainOk ? (
          <div className="b12-card warn b12-signoff"><h4 style={{ marginTop: 0 }}>Human sign-off</h4>
            <label className="b12-field">Reviewer <input type="text" aria-label="Reviewer" placeholder="Name, role" value={reviewer} onChange={(e) => setReviewer(e.target.value)} /></label>
            {REVIEW_CHECKS.map((t, i) => (
              <label key={t} className="b12-tog"><input type="checkbox" aria-label={t} checked={checks[i]} onChange={() => setChecks(checks.map((c, j) => (j === i ? !c : c)))} />
                {t}{i === 2 && (allIn ? " ✓" : " ✗")}</label>
            ))}
            <label className="b12-field">Comment <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
            <div className="b12-row">
              <button className="b12-btn primary" disabled={busy || !canApprove({ reviewer, checks })} onClick={() => void decide("approved")}>Approve snapshot</button>
              <button className="b12-btn danger" disabled={busy || !reviewer.trim()} onClick={() => void decide("rejected")}>Reject</button>
            </div>
            {error && <div className="b12-card bad" style={{ marginTop: 6 }}>{error}</div>}
            <div className="note">Each decision is appended to the snapshot's approval log, hash-chained to the previous entry and bound to the manifest SHA-256, so every planning decision traces back to approved data and a named person.</div>
          </div>
        ) : (
          <div className="b12-card bad">Sign-off unavailable: {log?.error ?? current.reason ?? (log && !log.chainOk ? "approval chain broken" : "approval log not readable")}{error ? ` — ${error}` : ""}</div>
        )
      )}
    </div>
  );
}
