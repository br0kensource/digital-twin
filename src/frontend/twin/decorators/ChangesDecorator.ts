import { ColorDef } from "@itwin/core-common";
import { type DecorateContext, GraphicType, IModelApp, type RenderGraphicOwner } from "@itwin/core-frontend";
import { Point3d } from "@itwin/core-geometry";
import type { TwinState } from "../storeState";
import { twinStore } from "../TwinStore";
import type { TwinDecorator } from "../viewportHooks";

/** Colours shared with the legend in the Layers widget. */
export const CHANGE_COLORS = {
  up: [242, 84, 91], down: [74, 222, 128], compared: [148, 163, 184], voxels: [242, 77, 242], newRoom: [56, 189, 248], asset: [245, 176, 65],
} as const;
const col = (k: keyof typeof CHANGE_COLORS, transparency = 0) => { const [r, g, b] = CHANGE_COLORS[k]; return ColorDef.from(r, g, b, transparency); };
const CELL = 0.5, Z = 0.03;

const square = (x: number, y: number, h: number) =>
  [Point3d.create(x - h, y - h, Z), Point3d.create(x + h, y - h, Z), Point3d.create(x + h, y + h, Z), Point3d.create(x - h, y + h, Z), Point3d.create(x - h, y - h, Z)];
const rect = (x0: number, y0: number, x1: number, y1: number, z = Z) =>
  [Point3d.create(x0, y0, z), Point3d.create(x1, y0, z), Point3d.create(x1, y1, z), Point3d.create(x0, y1, z), Point3d.create(x0, y0, z)];

/**
 * "Changes vs previous snapshot", drawn as a world overlay so the dose field, point cloud and room volumes never hide it:
 * cells compared in both surveys (grey), significant dose rises (red) and falls (green), changed LiDAR voxels (magenta),
 * rooms surveyed now but not last time (blue outline) and added/moved assets (amber outline).
 */
export class ChangesDecorator implements TwinDecorator {
  private _key?: string;
  private _graphic?: RenderGraphicOwner;
  private _state?: string;

  public onStateChanged(s: TwinState): boolean {
    const k = `${s.iModel?.key}|${s.layers.changes}|${!!s.data}`;
    if (k === this._state) return false;
    this._state = k;
    return true;
  }

  public decorate(context: DecorateContext): void {
    const s = twinStore.state, d = s.data, diff = d?.diff;
    if (!s.layers.changes || !d || !diff || context.viewport.iModel !== s.iModel) return;
    const key = s.iModel.key;
    if (key !== this._key || !this._graphic) {
      this.dispose();
      const b = context.createGraphic({ type: GraphicType.WorldOverlay });
      const quiet = diff.cells.filter((c) => !c.sig);
      if (quiet.length) {
        b.setSymbology(col("compared", 200), col("compared", 200), 1);
        for (const c of quiet) b.addShape(square(c.x, c.y, CELL / 2 - 0.02));
      }
      for (const [k, up] of [["up", true], ["down", false]] as const) {
        const cells = diff.cells.filter((c) => c.sig && c.delta > 0 === up);
        if (!cells.length) continue;
        b.setSymbology(col(k), col(k, 70), 2);
        for (const c of cells) b.addShape(square(c.x, c.y, CELL / 2 - 0.02));
        for (const c of cells) b.addLineString(square(c.x, c.y, CELL / 2 - 0.02));
      }
      const newRooms = diff.coverage.only_in_second ?? [];
      if (newRooms.length) {
        b.setSymbology(col("newRoom"), col("newRoom"), 3);
        for (const r of d.rooms.filter((x) => newRooms.includes(x.room_id))) b.addLineString(rect(r.x_min, r.y_min, r.x_max, r.y_max));
      }
      const touched = new Set([...diff.assets.added, ...diff.assets.moved]);
      if (touched.size) {
        b.setSymbology(col("asset"), col("asset"), 3);
        for (const a of d.assets.filter((x) => touched.has(x.asset_id))) b.addLineString(rect(a.x_min, a.y_min, a.x_max, a.y_max, a.z_max));
      }
      if (diff.changed_voxels.length) {
        b.setSymbology(col("voxels"), col("voxels"), 6);
        b.addPointString(diff.changed_voxels.map(([x, y, z]) => Point3d.create(x, y, z)));
      }
      this._graphic = IModelApp.renderSystem.createGraphicOwner(b.finish());
      this._key = key;
    }
    context.addDecoration(GraphicType.WorldOverlay, this._graphic);
  }

  public dispose(): void {
    this._graphic?.disposeGraphic();
    this._graphic = undefined;
    this._key = undefined;
  }
}
