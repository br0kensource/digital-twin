import { ColorDef } from "@itwin/core-common";
import {
  BeButton, type BeButtonEvent, type CanvasDecoration, type DecorateContext, EventHandled, GraphicType, type HitDetail,
} from "@itwin/core-frontend";
import { Arc3d, Point3d } from "@itwin/core-geometry";
import type { PrepReading } from "../../../common/prepTypes";
import { fmtDose, fmtPrecise } from "../lib/dose";
import { hotspots } from "../lib/hotspots";
import type { TwinState } from "../storeState";
import { twinStore } from "../TwinStore";
import type { TwinDecorator } from "../viewportHooks";

const PINK = ColorDef.from(255, 60, 140);

/** Pickable hotspot rings (MVP merge rule) with a tooltip; clicking one selects its dose reading. */
export class HotspotDecorator implements TwinDecorator {
  private _byId = new Map<string, PrepReading>();
  private _list: { id: string; r: PrepReading }[] = [];
  private _dataRef?: unknown;
  private _on?: boolean;

  public onStateChanged(s: TwinState): boolean {
    let changed = false;
    if (s.data !== this._dataRef) {
      this._dataRef = s.data;
      this._byId.clear();
      this._list = s.data && s.iModel ? hotspots(s.data.readings).map((r) => ({ id: s.iModel!.transientIds.getNext(), r })) : [];
      for (const h of this._list) this._byId.set(h.id, h.r);
      changed = true;
    }
    if (s.layers.hotspots !== this._on) { this._on = s.layers.hotspots; changed = true; }
    return changed;
  }

  /** Hotspots currently drawn, with their pickable ids (also used by tests). */
  public get hotspots() { return this._list; }

  public decorate(context: DecorateContext): void {
    const s = twinStore.state;
    if (!s.layers.hotspots || context.viewport.iModel !== s.iModel) return;
    for (const { id, r } of this._list) {
      const b = context.createGraphic({ type: GraphicType.WorldOverlay, pickable: { id } });
      b.setSymbology(PINK, PINK, 3);
      b.addArc(Arc3d.createXY(Point3d.create(r.x, r.y, 0.05), 0.5), false, false);
      b.addLineString([Point3d.create(r.x, r.y, 0), Point3d.create(r.x, r.y, 3)]);
      context.addDecorationFromBuilder(b);
      const top = context.viewport.worldToView(Point3d.create(r.x, r.y, 3));
      const label: CanvasDecoration = {
        position: top,
        drawDecoration: (ctx) => {
          const t = `☢ ${fmtDose(r.v)} µSv/h`;
          ctx.font = "bold 12px ui-monospace, monospace";
          const w = ctx.measureText(t).width;
          ctx.fillStyle = "rgba(10,15,20,.85)"; ctx.fillRect(6, -18, w + 8, 18);
          ctx.fillStyle = "#ff6aa8"; ctx.fillText(t, 10, -5);
        },
      };
      context.addCanvasDecoration(label);
    }
  }

  public testDecorationHit(id: string): boolean {
    return this._byId.has(id);
  }

  public tooltipText(id: string): string | undefined {
    const r = this._byId.get(id);
    return r && `Hotspot ☢ ${fmtPrecise(r.v)} µSv/h ± ${fmtPrecise(r.u)} (k=1) near ${r.asset_code ?? "—"} — measured, ${r.room_code ?? ""}`;
  }

  public async getDecorationToolTip(hit: HitDetail): Promise<string> {
    return this.tooltipText(hit.sourceId) ?? "";
  }

  public async onDecorationButtonEvent(hit: HitDetail, ev: BeButtonEvent): Promise<EventHandled> {
    const r = this._byId.get(hit.sourceId), s = twinStore.state;
    if (!r || ev.button !== BeButton.Data || !s.iModel) return EventHandled.No;
    const el = s.ids?.byTwin.get(r.id);
    if (el) s.iModel.selectionSet.replace(el);
    return EventHandled.Yes;
  }
}
