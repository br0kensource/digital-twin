import { type Decorator, IModelApp, type ScreenViewport } from "@itwin/core-frontend";
import { DoseOverrides } from "./DoseOverrides";
import { queryRows } from "./loadTwinData";
import { EXTRA_CATEGORIES, LAYER_GROUPS, type LayerKey } from "./lib/layers";
import { CATEGORY_IDS_SQL, ROOM_VOLUME_SUBCATEGORY_SQL } from "./lib/queries";
import { PickThroughOverrides } from "./PickThroughOverrides";
import type { TwinState } from "./storeState";
import { twinStore } from "./TwinStore";

/** A decorator that redraws when twin state changes. Later milestones register theirs here. */
export interface TwinDecorator extends Decorator {
  /** Called on every store change; return true when decorations must be invalidated. */
  onStateChanged?(s: TwinState): boolean;
  dispose?(): void;
}
const factories = new Map<string, () => TwinDecorator>();
export function registerTwinDecorator(name: string, factory: () => TwinDecorator): void {
  factories.set(name, factory);
}

export interface TwinHooks {
  decorators: Record<string, TwinDecorator>;
  overrides: DoseOverrides;
  categoryIds: Map<string, string>;
  dispose(): void;
}

/** Wire decorators, feature overrides and layer toggles into a newly opened viewport. */
export function installTwinViewport(vp: ScreenViewport): () => void {
  const disposers: (() => void)[] = [];
  const overrides = new DoseOverrides();
  const pickThrough = new PickThroughOverrides();
  vp.addFeatureOverrideProvider(pickThrough);
  disposers.push(() => vp.dropFeatureOverrideProvider(pickThrough));
  const hooks: TwinHooks = { decorators: {}, overrides, categoryIds: new Map(), dispose: () => disposers.splice(0).forEach((d) => d()) };

  for (const [name, make] of factories) {
    const d = make();
    hooks.decorators[name] = d;
    disposers.push(IModelApp.viewManager.addDecorator(d));
    disposers.push(() => d.dispose?.());
  }

  let lastData: unknown, lastLayers: unknown, overridesOn = false;
  const apply = async (s: TwinState) => {
    if (!s.iModel || s.iModel !== vp.iModel || !s.data || !s.ids) return;
    if (s.data !== lastData) {
      lastData = s.data;
      hooks.categoryIds = new Map((await queryRows(s.iModel, CATEGORY_IDS_SQL)).map(([id, name]) => [name as string, id as string]));
      overrides.update(s.data, s.ids);
      pickThrough.subCategoryIds = (await queryRows(s.iModel, ROOM_VOLUME_SUBCATEGORY_SQL)).map((r) => r[0] as string);
      vp.setFeatureOverrideProviderChanged();
      lastLayers = undefined;
    }
    if (s.layers !== lastLayers) {
      lastLayers = s.layers;
      for (const item of LAYER_GROUPS.flatMap((g) => g.items)) {
        const on = !!s.layers[item.key];
        const cats = [...("category" in item.target ? [item.target.category] : []), ...(EXTRA_CATEGORIES[item.key as LayerKey] ?? [])];
        const ids = cats.map((c) => hooks.categoryIds.get(c)).filter((x): x is string => !!x);
        if (ids.length) vp.changeCategoryDisplay(ids, on);
      }
      if (s.layers.doseColours && !overridesOn) { vp.addFeatureOverrideProvider(overrides); overridesOn = true; }
      else if (!s.layers.doseColours && overridesOn) { vp.dropFeatureOverrideProvider(overrides); overridesOn = false; }
      else if (overridesOn) vp.setFeatureOverrideProviderChanged();
    }
    let invalidate = false;
    for (const d of Object.values(hooks.decorators)) invalidate = (d.onStateChanged?.(s) ?? false) || invalidate;
    if (invalidate) vp.invalidateDecorations();
  };
  disposers.push(twinStore.subscribe(() => void apply(twinStore.state)));
  void apply(twinStore.state);

  (window as any).__b12 = { ...((window as any).__b12 ?? {}), hooks };
  return () => hooks.dispose();
}
