import { CategorySelector, DisplayStyle3d, ModelSelector, type SnapshotDb, SpatialViewDefinition } from "@itwin/core-backend";
import type { Id64String } from "@itwin/core-bentley";
import { ColorDef, RenderMode, ViewFlags } from "@itwin/core-common";
import type { Range3d } from "@itwin/core-geometry";
import { CATEGORY_NAMES, HIDDEN_BY_DEFAULT, type TwinStructure } from "./structure";

/** Saved default view: iso camera over the project, background map OFF (build brief rule 1). */
export function insertDefaultView(db: SnapshotDb, s: TwinStructure, range: Range3d, name: string, label: string): Id64String {
  const models = [s.physicalModelId, s.roomsModelId, s.surveyModelId, s.labModelId];
  const modelSelectorId = ModelSelector.insert(db, s.definitionModelId, `${name} models`, models);
  const cats = CATEGORY_NAMES.filter((c) => !HIDDEN_BY_DEFAULT.includes(c)).map((c) => s.categories[c]);
  const categorySelectorId = CategorySelector.insert(db, s.definitionModelId, `${name} categories`, cats);
  const displayStyleId = DisplayStyle3d.insert(db, s.definitionModelId, `${name} offline style`, {
    backgroundColor: ColorDef.from(10, 15, 20),
    viewFlags: ViewFlags.fromJSON({ renderMode: RenderMode.SmoothShade, backgroundMap: false, grid: false, acs: false, visEdges: false, noTransp: false, noCameraLights: false, shadows: false }),
  });
  const viewId = SpatialViewDefinition.insertWithCamera(db, s.definitionModelId, label, modelSelectorId, categorySelectorId, displayStyleId, range);
  db.views.setDefaultViewId(viewId);
  return viewId;
}
