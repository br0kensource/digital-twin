import type { Id64String } from "@itwin/core-bentley";
import { FeatureAppearance } from "@itwin/core-common";
import type { FeatureOverrideProvider, FeatureSymbology, Viewport } from "@itwin/core-frontend";

/**
 * Room volumes are translucent boxes around everything in a room. A sub-category "dontLocate" flag does NOT let
 * picks pass through (the volume still wins the pick buffer and is then rejected: "SubCategory has locate turned off"),
 * so we mark the volume sub-category nonLocatable: it is left out of readPixels and clicks reach the assets/readings inside.
 */
export class PickThroughOverrides implements FeatureOverrideProvider {
  private static readonly _appearance = FeatureAppearance.fromJSON({ nonLocatable: true });
  public subCategoryIds: Id64String[] = [];

  public addFeatureOverrides(ovr: FeatureSymbology.Overrides, _vp: Viewport): void {
    for (const subCategoryId of this.subCategoryIds) ovr.override({ subCategoryId, appearance: PickThroughOverrides._appearance });
  }
}
