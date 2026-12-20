import { IModelApp } from "@itwin/core-frontend";
import { tagList, viewStatus } from "../lib/aggregate";
import { fmtDose } from "../lib/dose";
import type { RouteResult, RouteStats } from "../lib/route";
import { clearRoute, computeRoute, demoRoute } from "../routeActions";
import { PickRouteTool } from "../tools/PickRouteTool";
import { twinStore, useTwin } from "../TwinStore";

export const HONESTY_NOTE =
  "Illustrative only: ambient dose rate at 0.5 m detector height, interpolated (IDW) between readings, no body or shielding model. Like any twin-assisted plan it requires sign-off by a qualified person before use.";

function Card({ r, title, color, taskMin }: { r: RouteStats; title: string; color: string; taskMin: number }) {
  return (
    <div className="b12-card" style={{ borderLeft: `4px solid ${color}` }}>
      <div className="hdr"><b>{title}</b><span className="mono">{r.len.toFixed(1)} m · {(r.time / 60).toFixed(1)} min</span></div>
      <div className="b12-kv">
        <div className="k">Transit dose</div><div className="v mono">{r.transit.toFixed(2)} µSv each way</div>
        <div className="k">At task ({taskMin} min)</div><div className="v mono">{r.task.toFixed(2)} µSv @ {fmtDose(r.endDose)} µSv/h</div>
        <div className="k">Est. total</div><div className="v mono"><b>{r.total.toFixed(2)} µSv</b> (in + task + out)</div>
        <div className="k">Max on route</div><div className="v mono">{fmtDose(r.mx)} µSv/h</div>
        <div className="k">Extrapolated</div><div className="v">{(r.extrap * 100).toFixed(0)}% of path &gt;1.5 m from a reading {r.extrap > 0.2 && <span className="b12-pill pend">low confidence</span>}</div>
      </div>
    </div>
  );
}

function Result({ res, taskMin }: { res: RouteResult; taskMin: number }) {
  if ("err" in res) return <div className="b12-card bad">{res.err}</div>;
  return (
    <>
      <Card r={res.short} title="Shortest path" color="#d8e0ea" taskMin={taskMin} />
      <Card r={res.alara} title="Lowest-dose path" color="#2dd4bf" taskMin={taskMin} />
      <div className="note b12-route-summary">
        {res.savePct > 1
          ? <>Lowest-dose route cuts transit dose by <b>{res.savePct.toFixed(0)}%</b> for {res.extraM.toFixed(1)} m extra walking.</>
          : "Lowest-dose route is the same as or no better than the shortest route."}
      </div>
    </>
  );
}

export function RouteWidget() {
  const route = useTwin((s) => s.route);
  const current = useTwin((s) => s.current);
  const view = useTwin((s) => s.view);
  const snapshots = useTwin((s) => s.snapshots);
  const meta = useTwin((s) => s.data?.meta);
  const vs = current ? viewStatus(current, view, snapshots, meta) : undefined;
  const approved = vs?.status === "approved";
  const what = vs?.aggregate ? `the aggregate through ${current?.tag}` : `snapshot ${current?.tag}`;
  const set = (patch: Partial<typeof route>) => { twinStore.setState({ route: { ...twinStore.state.route, ...patch } }); computeRoute(); };
  return (
    <div className="b12-w b12-route">
      <div className="b12-card">
        <b>Dose-aware route planner</b>
        <div className="note">Compares the shortest path with a lowest-dose path over the <b>measured</b> dose field of {what}, through surveyed floor and door openings detected in the LiDAR.</div>
        {!approved && <div className="b12-review-only">FOR REVIEW ONLY — {vs?.aggregate ? `the aggregate includes surveys not approved for planning use (${tagList([...vs.aggregate.pending, ...vs.aggregate.unknown, ...vs.aggregate.rejected])})` : `snapshot ${current?.tag} is not approved for planning use`}.</div>}
        <div className="b12-row" style={{ marginTop: 8 }}>
          <button className="b12-btn primary" onClick={() => void IModelApp.tools.run(PickRouteTool.toolId)}>{route.picking ? "Click A then B…" : "Pick A → B in view"}</button>
          <button className="b12-btn" onClick={demoRoute} title="From where the robot entered to the asset next to the highest measured reading">Demo: entrance → peak-dose asset</button>
          <button className="b12-btn" onClick={clearRoute}>Clear</button>
        </div>
        <div className="b12-row" style={{ marginTop: 8 }}>
          <label>Walking speed <input type="number" step={0.1} min={0.2} max={2} value={route.speed} style={{ width: 56 }}
            onChange={(e) => set({ speed: Math.min(2, Math.max(0.2, Number(e.target.value) || 0.8)) })} /> m/s</label>
          <label>Task time <input type="number" step={1} min={0} max={240} value={route.taskMin} style={{ width: 56 }}
            onChange={(e) => set({ taskMin: Math.min(240, Math.max(0, Number(e.target.value) || 0)) })} /> min</label>
        </div>
      </div>
      {route.demoTarget && route.result && !("err" in route.result) && <div className="note">Demo route: robot entry point → beside <b>{route.demoTarget}</b> (asset next to the peak reading).</div>}
      {route.result && <Result res={route.result as RouteResult} taskMin={route.taskMin} />}
      <p className="note">{HONESTY_NOTE}</p>
    </div>
  );
}
