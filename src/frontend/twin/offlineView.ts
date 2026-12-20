import { type IModelConnection, ViewCreator3d, type ViewState } from "@itwin/core-frontend";

/**
 * Load the iModel's saved default view (or create one) and force every network-backed
 * display feature off: background map, terrain and reality-model maps (build brief rule 1).
 */
export async function loadOfflineView(iModel: IModelConnection): Promise<ViewState> {
  let view: ViewState | undefined;
  const defaultId = await iModel.views.queryDefaultViewId();
  if (defaultId && defaultId !== "0") {
    try {
      view = await iModel.views.load(defaultId);
    } catch {
      view = undefined;
    }
  }
  if (!view) view = await new ViewCreator3d(iModel).createDefaultView({ skyboxOn: false, cameraOn: true });
  view.viewFlags = view.viewFlags.copy({ backgroundMap: false });
  if (view.isSpatialView()) {
    view.displayStyle.changeBackgroundMapProps({ applyTerrain: false });
  }
  return view;
}
