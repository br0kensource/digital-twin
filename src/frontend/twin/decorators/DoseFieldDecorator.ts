import { ColorDef } from "@itwin/core-common";
import { type DecorateContext, GraphicType, IModelApp, type RenderGraphicOwner } from "@itwin/core-frontend";
import { Point3d } from "@itwin/core-geometry";
import { fieldCells } from "../lib/doseField";
import type { TwinState } from "../storeState";
import { twinStore } from "../TwinStore";
import type { TwinDecorator } from "../viewportHooks";

const FIELD_Z = 0.01;

/** IDW dose field (or coverage map, or aggregate data age) drawn as coloured plan cells at z = 0.01; dose cells > 1.5 m from a reading are faded. */
export class DoseFieldDecorator implements TwinDecorator {
  private _key?: string;
  private _graphic?: RenderGraphicOwner;
  private _mode?: string;
  private _type: GraphicType.Scene | GraphicType.WorldOverlay = GraphicType.Scene;

  private modeOf(s: TwinState): "dose" | "coverage" | "age" | undefined {
    if (s.layers.coverageMap) return "coverage";
    if (s.layers.dataAge && s.data?.planGrid.owner) return "age";
    return s.layers.doseField ? "dose" : undefined;
  }

  public onStateChanged(s: TwinState): boolean {
    const mode = `${s.iModel?.key}|${this.modeOf(s)}|${!!s.data}`;
    if (mode === this._mode) return false;
    this._mode = mode;
    return true;
  }

  public decorate(context: DecorateContext): void {
    const s = twinStore.state;
    const mode = this.modeOf(s);
    if (!mode || !s.data || context.viewport.iModel !== s.iModel) return;
    const key = `${s.iModel.key}|${mode}`;
    if (key !== this._key || !this._graphic) {
      this.dispose();
      // data age is drawn over everything (translucent) so it reads as a map of survey dates, not hidden under the point cloud
      this._type = mode === "age" ? GraphicType.WorldOverlay : GraphicType.Scene;
      const b = context.createGraphic({ type: this._type });
      const groups = new Map<string, { color: ColorDef; cells: ReturnType<typeof fieldCells> }>();
      for (const c of fieldCells(s.data.planGrid, mode)) {
        // quantise to keep symbology changes (draw batches) low
        const q = c.rgb.map((v) => Math.min(255, Math.round(v / 6) * 6));
        const k = `${q.join(",")},${c.alpha}`;
        let g = groups.get(k);
        if (!g) groups.set(k, (g = { color: ColorDef.from(q[0], q[1], q[2], 255 - c.alpha), cells: [] }));
        g.cells.push(c);
      }
      for (const g of groups.values()) {
        b.setSymbology(g.color, g.color, 1);
        for (const c of g.cells) {
          const x1 = c.x0 + c.size, y1 = c.y0 + c.size;
          b.addShape([Point3d.create(c.x0, c.y0, FIELD_Z), Point3d.create(x1, c.y0, FIELD_Z), Point3d.create(x1, y1, FIELD_Z), Point3d.create(c.x0, y1, FIELD_Z), Point3d.create(c.x0, c.y0, FIELD_Z)]);
        }
      }
      this._graphic = IModelApp.renderSystem.createGraphicOwner(b.finish());
      this._key = key;
    }
    context.addDecoration(this._type, this._graphic);
  }

  public dispose(): void {
    this._graphic?.disposeGraphic();
    this._graphic = undefined;
    this._key = undefined;
  }
}
