import { Viewer } from "@itwin/desktop-viewer-react";
import { useEffect, useMemo, useRef } from "react";

import { facilityLabel, type PrepMeta } from "../../common/prepTypes";
import type { ApprovalStatus, DataFolderState, SnapshotInfo, TwinView } from "../../common/TwinIpc";
import { viewerRpcs } from "../../common/ViewerConfig";
import { unifiedSelectionStorage } from "../../selectionStorage";
import { activeBimPath, effectiveView, tagList, viewStatus } from "./lib/aggregate";
import { loadOfflineView } from "./offlineView";
import { twinStore, useTwin } from "./TwinStore";
import { standardUiProviders } from "./uiProviders";
import { showTwinWidget, TwinWidgetsProvider } from "./widgets/TwinWidgetsProvider";
import "./TwinRoute.scss";

const PILL: Record<ApprovalStatus, [string, string]> = {
  approved: ["ok", "Approved"],
  rejected: ["bad", "Rejected"],
  pending_review: ["pend", "Pending review"],
  unknown: ["grey", "Unknown"],
};

export const StatusPill = ({ status }: { status: ApprovalStatus }) => (
  <span className={`b12-pill ${PILL[status][0]}`}>{PILL[status][1]}</span>
);

function Banner({ current, snapshots, view, meta }: { current: SnapshotInfo; snapshots: SnapshotInfo[]; view: TwinView; meta?: PrepMeta }) {
  const vs = viewStatus(current, view, snapshots, meta);
  const n = String(current.version).padStart(3, "0");
  const approved = [...snapshots].reverse().find((s) => s.status === "approved");
  const latestApproved = approved && approved.tag !== current.tag && (
    <> Latest approved: <button className="b12-link" onClick={() => twinStore.selectSnapshot(approved.tag)}>{approved.tag}</button>.</>
  );
  if (vs.aggregate) {
    const a = vs.aggregate;
    let warn: string | undefined;
    if (a.rejected.length) warn = `⚠ ${tagList(a.rejected)} ${a.rejected.length > 1 ? "were" : "was"} rejected after this aggregate was built. Rebuild it before use.`;
    else if (a.unknown.length) warn = `⚠ Approval status of ${tagList(a.unknown)} is unknown. Treat as not approved.`;
    else if (a.pending.length) warn = `⚠ Includes ${a.pending.length} survey${a.pending.length > 1 ? "s" : ""} pending review (${tagList(a.pending)}). Not approved for planning use.`;
    return (
      <div className={`b12-banner ${vs.status === "approved" ? "info" : vs.status === "unknown" ? "bad" : "pend"}`} role="alert">
        <b>Aggregate through {current.tag}:</b> {a.surveys.length} survey{a.surveys.length > 1 ? "s" : ""} combined; in each area the most recent survey that covered it wins (Layers → Data age shows which).
        {warn && <> {warn}</>}
        {vs.status === "approved" && <> All approved.</>}
        {" "}<button className="b12-link" onClick={() => twinStore.setView("snapshot")}>Show {current.tag} only</button>
      </div>
    );
  }
  if (current.status === "approved") return null;
  let text: string;
  if (current.status === "rejected") text = `Snapshot v${n} was rejected at review. Do not use for planning.`;
  else if (current.status === "pending_review") text = `⚠ Snapshot v${n} is pending human review — not approved for planning use.`;
  else text = `⚠ Approval status of snapshot v${n} is unknown (${current.reason ?? "approval log unavailable"}) — treat as not approved.`;
  return (
    <div className={`b12-banner ${current.status === "rejected" ? "bad" : "pend"}`} role="alert">
      {text}
      {latestApproved}
      {current.status === "pending_review" && <> <button className="b12-link" onClick={() => showTwinWidget("b12.review")}>Open review →</button></>}
    </div>
  );
}

/** Snapshot buttons in a horizontal scroller: wheel scrolls sideways, the selected one is kept in view. */
function SnapshotStrip({ snapshots, current }: { snapshots: SnapshotInfo[]; current?: SnapshotInfo }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    // the strip narrows when the title fills in after load: keep the selected snapshot in view
    const ro = new ResizeObserver(() => el.querySelector(".b12-snap.on")?.scrollIntoView({ block: "nearest", inline: "nearest" }));
    ro.observe(el);
    return () => { el.removeEventListener("wheel", onWheel); ro.disconnect(); };
  }, []);
  useEffect(() => {
    ref.current?.querySelector(".b12-snap.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current?.tag, snapshots.length]);
  return (
    <nav ref={ref} className="b12-snaps" aria-label="Snapshots">
      {snapshots.map((s) => (
        <button key={s.tag} className={`b12-snap ${s.tag === current?.tag ? "on" : ""}`} onClick={() => twinStore.selectSnapshot(s.tag)}>
          <span className="v">{s.tag}</span> <StatusPill status={s.status} />
        </button>
      ))}
    </nav>
  );
}

function ViewToggle({ current, view }: { current?: SnapshotInfo; view: TwinView }) {
  const shown = effectiveView(current, view);
  const can = !!current?.aggregateBimPath;
  const why = !current ? "" : can ? `All surveys up to ${current.tag} combined` : current.version <= 1 ? `${current.tag} is the first survey, so there is nothing to aggregate` : "No aggregate was built for this snapshot (File → Rebuild twin from data folder)";
  return (
    <div className="b12-seg b12-viewseg" role="group" aria-label="View">
      <button className={shown === "snapshot" ? "on" : ""} onClick={() => twinStore.setView("snapshot")} title="Only this survey's data">Snapshot</button>
      <button className={shown === "aggregate" ? "on" : ""} disabled={!can} onClick={() => twinStore.setView("aggregate")} title={why}>Aggregate</button>
    </div>
  );
}

/** Covers the viewer while a data folder is prepared and built (File → Open data folder…). */
function BuildOverlay({ building }: { building: NonNullable<DataFolderState["building"]> }) {
  const pct = building.total ? Math.round((100 * building.done) / building.total) : 0;
  return (
    <div className="b12-build" role="status" aria-live="polite">
      <div className="b12-build-card">
        <h2>Building the twin</h2>
        <p className="b12-build-folder" title={building.folder}>{building.folder}</p>
        <div className="b12-build-bar"><div style={{ width: `${pct}%` }} /></div>
        <p>{building.message} · {pct}%</p>
        <p className="b12-build-note">Every survey becomes its own snapshot, plus combined views. This can take a minute or two for a large dataset. Building only reads the data folder.</p>
      </div>
    </div>
  );
}

function DataFolderError({ error }: { error: NonNullable<DataFolderState["error"]> }) {
  return (
    <div className="b12-banner bad" role="alert">
      Could not open <b>{error.folder}</b>: {error.message}{" "}
      <button className="b12-link" onClick={() => void twinStore.openDataFolder()}>Choose another folder</button>{" · "}
      <button className="b12-link" onClick={() => void twinStore.dismissDataFolderError()}>Dismiss</button>
    </div>
  );
}

function EmptyState({ dataFolder }: { dataFolder?: DataFolderState }) {
  if (dataFolder?.building) return null;
  return (
    <div className="b12-empty">
      <h2>Open survey data</h2>
      <p>Choose a survey data folder to build the twin. It is the folder that contains <code>dataset.json</code> and a <code>snapshots</code> folder (for example <code>example_1</code>).</p>
      <button className="b12-primary" onClick={() => void twinStore.openDataFolder()}>Open data folder…</button>
      <p className="b12-empty-note">You can also use File → Open data folder… (Ctrl+O) at any time. The app reopens the last folder next time it starts.</p>
    </div>
  );
}

export const TwinRoute = () => {
  const snapshots = useTwin((s) => s.snapshots);
  const current = useTwin((s) => s.current);
  const view = useTwin((s) => s.view);
  const meta = useTwin((s) => s.data?.meta);
  const notice = useTwin((s) => s.data?.meta?.synthetic_notice);
  const facility = useTwin((s) => (s.data?.meta ? facilityLabel(s.data.meta, " ") : undefined));
  const uiProviders = useMemo(() => [...standardUiProviders(), new TwinWidgetsProvider()], []);
  // stable props: a new object here makes the Viewer reload its view (camera jumps back) on every store update
  const viewportOptions = useMemo(() => ({ viewState: loadOfflineView }), []);
  const dataFolder = useTwin((s) => s.dataFolder);

  useEffect(() => {
    void twinStore.init();
  }, []);

  useEffect(() => {
    document.title = `${facility ? `${facility} · ` : ""}Snapshot Twin (SYNTHETIC DATA)`;
  }, [facility]);

  return (
    <div className="b12-root">
      <header className="b12-bar">
        <span className="b12-title">{facility ? `${facility} · snapshot twin` : "Snapshot twin"}</span>
        <span className="b12-badge" title={notice ?? "Procedurally generated. Not real facility or radiation data."}>SYNTHETIC DATA</span>
        <ViewToggle current={current} view={view} />
        <SnapshotStrip snapshots={snapshots} current={current} />
        <button className="b12-open" onClick={() => void twinStore.openDataFolder()} disabled={!!dataFolder?.building}
          title={dataFolder ? `Showing ${dataFolder.folder}. Open another survey data folder (Ctrl+O)` : "Open a survey data folder (Ctrl+O)"}>
          Open data folder…
        </button>
      </header>
      {dataFolder?.error && <DataFolderError error={dataFolder.error} />}
      {current && <Banner current={current} snapshots={snapshots} view={view} meta={meta} />}
      <main className="b12-viewer">
        {current ? (
          <Viewer
            key={activeBimPath(current, view)}
            clientId=""
            rpcInterfaces={viewerRpcs}
            filePath={activeBimPath(current, view)}
            uiProviders={uiProviders}
            viewportOptions={viewportOptions}
            onIModelConnected={twinStore.attach}
            enablePerformanceMonitors={false}
            selectionStorage={unifiedSelectionStorage}
          />
        ) : (
          <EmptyState dataFolder={dataFolder} />
        )}
        {dataFolder?.building && <BuildOverlay building={dataFolder.building} />}
      </main>
    </div>
  );
};
