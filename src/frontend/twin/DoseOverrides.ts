import type { Id64String } from "@itwin/core-bentley";
import { ColorDef, FeatureAppearance } from "@itwin/core-common";
import type { FeatureOverrideProvider, FeatureSymbology, Viewport } from "@itwin/core-frontend";
import { doseRGB } from "./lib/dose";
import type { TwinData, TwinIdMap } from "./storeState";

const toColor = (v: number) => {
  const [r, g, b] = doseRGB(v);
  return ColorDef.from(Math.round(r), Math.round(g), Math.round(b));
};

/** Colours dose readings by measured value and assets by max measured dose nearby (MVP log ramp). */
export class DoseOverrides implements FeatureOverrideProvider {
  private _colors = new Map<Id64String, ColorDef>();

  public update(data: TwinData | undefined, ids: TwinIdMap | undefined): void {
    this._colors.clear();
    if (!data || !ids) return;
    for (const r of data.readings) {
      const id = ids.byTwin.get(r.id);
      if (id) this._colors.set(id, toColor(r.v));
    }
    for (const a of data.assets) {
      const id = a.active && a.max_dose_nearby != null ? ids.byTwin.get(a.asset_id) : undefined;
      if (id) this._colors.set(id, toColor(a.max_dose_nearby!));
    }
  }

  public colorFor(elementId: Id64String): ColorDef | undefined {
    return this._colors.get(elementId);
  }

  public addFeatureOverrides(ovr: FeatureSymbology.Overrides, _vp: Viewport): void {
    for (const [elementId, color] of this._colors) ovr.override({ elementId, appearance: FeatureAppearance.fromRgb(color) });
  }
}
