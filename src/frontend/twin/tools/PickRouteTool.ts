import { type BeButtonEvent, EventHandled, IModelApp, PrimitiveTool, type Viewport } from "@itwin/core-frontend";
import { computeRoute } from "../routeActions";
import { twinStore } from "../TwinStore";

/** Click A, then B, in the view; then compute shortest vs lowest-dose routes. */
export class PickRouteTool extends PrimitiveTool {
  public static override toolId = "B12.PickRoute";
  public static override iconSpec = "icon-route";

  public override requireWriteableTarget(): boolean { return false; }
  public override isCompatibleViewport(vp: Viewport | undefined, isSelectedViewChange: boolean): boolean {
    return super.isCompatibleViewport(vp, isSelectedViewChange) && vp?.iModel === twinStore.state.iModel;
  }

  public override async onPostInstall(): Promise<void> {
    await super.onPostInstall();
    const r = twinStore.state.route;
    twinStore.setState({ route: { picking: true, speed: r.speed, taskMin: r.taskMin } });
    IModelApp.notifications.outputPrompt("Route: click start A on surveyed floor");
  }

  public override async onDataButtonDown(ev: BeButtonEvent): Promise<EventHandled> {
    const r = twinStore.state.route, p: [number, number] = [ev.point.x, ev.point.y];
    if (!r.a) {
      twinStore.setState({ route: { ...r, a: p } });
      IModelApp.notifications.outputPrompt("Route: click end B");
      return EventHandled.Yes;
    }
    twinStore.setState({ route: { ...r, b: p, picking: false } });
    computeRoute();
    await this.exitTool();
    return EventHandled.Yes;
  }

  public override async onResetButtonUp(_ev: BeButtonEvent): Promise<EventHandled> {
    twinStore.setState({ route: { ...twinStore.state.route, picking: false } });
    await this.exitTool();
    return EventHandled.Yes;
  }

  public override async onRestartTool(): Promise<void> {
    await this.exitTool();
  }
}
