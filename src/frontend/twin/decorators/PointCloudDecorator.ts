import { ColorDef } from "@itwin/core-common";
import { type DecorateContext, GraphicType, IModelApp, type RenderGraphicOwner } from "@itwin/core-frontend";
import { Point3d } from "@itwin/core-geometry";
import { binPoints, type PointSet } from "../lib/points";
import type { TwinState } from "../storeState";
import { twinStore } from "../TwinStore";
import type { TwinDecorator } from "../viewportHooks";

const POINT_WEIGHT = 2;

/** M3 option 1: voxel-decimated LiDAR points as Scene point strings, one per colour bin, below the section cut. */
export class PointCloudDecorator implements TwinDecorator {
  private _key?: string;
  private _graphic?: RenderGraphicOwner;
  private _state?: string;

  private keyOf(s: TwinState): string | undefined {
    return s.layers.pointCloud && s.data?.points ? `${s.iModel?.key}|${s.colorMode}|${s.cutHeight.toFixed(1)}` : undefined;
  }

  /** Current cache key: snapshot | colour mode | cut height (also read by tests). */
  public get key() { return this._key; }

  public onStateChanged(s: TwinState): boolean {
    const k = `${this.keyOf(s)}`;
    if (k === this._state) return false;
    this._state = k;
    return true;
  }

  public decorate(context: DecorateContext): void {
    const s = twinStore.state;
    const key = this.keyOf(s);
    const ps = s.data?.points as PointSet | undefined;
    if (!key || !ps || context.viewport.iModel !== s.iModel) return;
    if (key !== this._key || !this._graphic) {
      this.dispose();
      const b = context.createGraphic({ type: GraphicType.Scene });
      for (const bin of binPoints(ps, s.colorMode, s.cutHeight)) {
        const c = ColorDef.from(Math.round(bin.rgb[0]), Math.round(bin.rgb[1]), Math.round(bin.rgb[2]));
        b.setSymbology(c, c, POINT_WEIGHT);
        const pts: Point3d[] = new Array(bin.xyz.length / 3);
        for (let i = 0; i < pts.length; i++) pts[i] = Point3d.create(bin.xyz[i * 3], bin.xyz[i * 3 + 1], bin.xyz[i * 3 + 2]);
        b.addPointString(pts);
      }
      this._graphic = IModelApp.renderSystem.createGraphicOwner(b.finish());
      this._key = key;
    }
    context.addDecoration(GraphicType.Scene, this._graphic);
  }

  public dispose(): void {
    this._graphic?.disposeGraphic();
    this._graphic = undefined;
    this._key = undefined;
  }
}
