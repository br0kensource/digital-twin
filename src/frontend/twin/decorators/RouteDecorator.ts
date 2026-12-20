import { ColorDef, LinePixels } from "@itwin/core-common";
import { type DecorateContext, GraphicType } from "@itwin/core-frontend";
import { Point3d } from "@itwin/core-geometry";
import type { TwinState } from "../storeState";
import { twinStore } from "../TwinStore";
import type { TwinDecorator } from "../viewportHooks";

const Z = 0.12;
const WHITE = ColorDef.from(216, 224, 234), TEAL = ColorDef.from(45, 212, 191), BLUE = ColorDef.from(56, 189, 248), AMBER = ColorDef.from(245, 176, 65);

/** Shortest (white dashed) and lowest-dose (teal) routes plus A/B pins. */
export class RouteDecorator implements TwinDecorator {
  private _ref?: unknown;
  public onStateChanged(s: TwinState): boolean {
    if (s.route === this._ref) return false;
    this._ref = s.route;
    return true;
  }

  public decorate(context: DecorateContext): void {
    const s = twinStore.state, r = s.route;
    if (context.viewport.iModel !== s.iModel || (!r.a && !r.b)) return;
    const b = context.createGraphic({ type: GraphicType.WorldOverlay });
    if (r.result && !("err" in r.result)) {
      for (const [k, color, px, w] of [["short", WHITE, LinePixels.Code2, 2], ["alara", TEAL, LinePixels.Solid, 4]] as const) {
        b.setSymbology(color, color, w, px);
        b.addLineString(r.result[k].pts.map(([x, y]) => Point3d.create(x, y, Z)));
      }
    }
    for (const [p, c] of [[r.a, BLUE], [r.b, AMBER]] as const) {
      if (!p) continue;
      b.setSymbology(c, c, 14);
      b.addPointString([Point3d.create(p[0], p[1], Z)]);
    }
    context.addDecorationFromBuilder(b);
  }
}
