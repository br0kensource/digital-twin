import { demoEndpoints } from "./lib/demoRoute";
import { planRoute, type RouteResult } from "./lib/route";
import { twinStore } from "./TwinStore";

/** Recompute the route from the store's A/B, speed and task time. */
export function computeRoute(): void {
  const s = twinStore.state, { a, b, speed, taskMin } = s.route;
  const result: RouteResult | undefined = a && b && s.data ? planRoute(s.data.planGrid, a, b, speed, taskMin) : undefined;
  twinStore.setState({ route: { ...s.route, result } });
}

/** Demo for any dataset: robot entry point → beside the asset next to the snapshot's peak reading (see lib/demoRoute). */
export function demoRoute(): void {
  const s = twinStore.state, d = s.data;
  if (!d) return;
  const e = demoEndpoints(d.planGrid, d.trajectory, d.readings, d.assets);
  if ("err" in e) {
    twinStore.setState({ route: { ...s.route, picking: false, a: undefined, b: undefined, demoTarget: undefined, result: e } });
    return;
  }
  twinStore.setState({ route: { ...s.route, picking: false, a: e.a, b: e.b, demoTarget: e.target } });
  computeRoute();
}

export function clearRoute(): void {
  const r = twinStore.state.route;
  twinStore.setState({ route: { picking: false, speed: r.speed, taskMin: r.taskMin } });
}
