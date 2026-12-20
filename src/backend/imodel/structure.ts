import {
  DefinitionModel, InformationRecordModel, PhysicalModel, type SnapshotDb, SpatialCategory, SpatialLocationModel, SubCategory,
} from "@itwin/core-backend";
import type { Id64String } from "@itwin/core-bentley";
import { ColorDef, IModel, type SubCategoryAppearance } from "@itwin/core-common";

export const CATEGORY_NAMES = [
  "Rooms", "Assets", "Removed assets", "Dose readings", "Swabs", "Air samples",
  "Photo stations", "Doors", "GA overlay", "Blind spots", "Trajectory",
] as const;
export type CategoryName = (typeof CATEGORY_NAMES)[number];

/** Categories hidden in the saved default view (toggled on from the Layers widget). */
export const HIDDEN_BY_DEFAULT: CategoryName[] = ["GA overlay", "Trajectory"];

const APPEARANCE: Record<CategoryName, SubCategoryAppearance.Props> = {
  "Rooms": { color: ColorDef.from(91, 139, 214).toJSON(), weight: 2 },
  "Assets": { color: ColorDef.from(45, 212, 191).toJSON() },
  "Removed assets": { color: ColorDef.from(242, 84, 91).toJSON(), transp: 0.5, style: undefined },
  "Dose readings": { color: ColorDef.from(246, 146, 64).toJSON() },
  "Swabs": { color: ColorDef.from(192, 132, 252).toJSON() },
  "Air samples": { color: ColorDef.from(56, 189, 248).toJSON() },
  "Photo stations": { color: ColorDef.from(216, 224, 234).toJSON(), transp: 0.4 },
  "Doors": { color: ColorDef.from(148, 163, 184).toJSON(), transp: 0.3 },
  "GA overlay": { color: ColorDef.from(245, 176, 65).toJSON(), weight: 2 },
  "Blind spots": { color: ColorDef.from(242, 84, 91).toJSON(), transp: 0.45 },
  "Trajectory": { color: ColorDef.from(56, 189, 248).toJSON(), weight: 2 },
};

export interface TwinStructure {
  definitionModelId: Id64String;
  physicalModelId: Id64String;
  roomsModelId: Id64String;
  surveyModelId: Id64String;
  labModelId: Id64String;
  recordsModelId: Id64String;
  categories: Record<CategoryName, Id64String>;
  /** Sub-category of "Rooms" for the translucent volume box; not locatable so clicks reach what is inside. */
  roomVolumeSubCategoryId: Id64String;
}

/** name: short facility name for definition containers; label: e.g. "B12 Level G" for the physical model. */
export function createStructure(db: SnapshotDb, name: string, label: string): TwinStructure {
  const root = IModel.rootSubjectId;
  const definitionModelId = DefinitionModel.insert(db, root, `${name} definitions`);
  const categories = {} as Record<CategoryName, Id64String>;
  for (const name of CATEGORY_NAMES) categories[name] = SpatialCategory.insert(db, definitionModelId, name, APPEARANCE[name]);
  const roomVolumeSubCategoryId = SubCategory.insert(db, categories.Rooms, "Volume", {
    color: ColorDef.from(91, 139, 214).toJSON(), fill: ColorDef.from(91, 139, 214).toJSON(), transp: 0.88, transpFill: 0.88, dontLocate: true, dontSnap: true,
  });
  return {
    definitionModelId,
    physicalModelId: PhysicalModel.insert(db, root, label),
    roomsModelId: SpatialLocationModel.insert(db, root, "Rooms"),
    surveyModelId: SpatialLocationModel.insert(db, root, "Survey data"),
    labModelId: SpatialLocationModel.insert(db, root, "Lab samples"),
    recordsModelId: InformationRecordModel.insert(db, root, "Records"),
    categories,
    roomVolumeSubCategoryId,
  };
}
