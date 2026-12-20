import { StagePanelLocation, StagePanelSection, StagePanelState, UiFramework, type UiItemsProvider, type Widget, WidgetState } from "@itwin/appui-react";
import { InspectorWidget } from "./InspectorWidget";
import { LayersWidget } from "./LayersWidget";
import { RouteWidget } from "./RouteWidget";
import { ReviewWidget } from "./ReviewWidget";
import { UnknownsWidget } from "./UnknownsWidget";
import "./widgets.scss";

/** All custom B12 widgets. Later milestones append to TWIN_WIDGETS. */
export const TWIN_WIDGETS: Widget[] = [
  {
    id: "b12.inspector",
    label: "Inspector",
    defaultState: WidgetState.Open,
    canFloat: true,
    content: <InspectorWidget />,
    layouts: { standard: { location: StagePanelLocation.Left, section: StagePanelSection.Start } },
  },
  {
    id: "b12.layers",
    label: "Layers & legend",
    defaultState: WidgetState.Open,
    canFloat: true,
    content: <LayersWidget />,
    layouts: { standard: { location: StagePanelLocation.Left, section: StagePanelSection.End } },
  },
  {
    id: "b12.route",
    label: "Route",
    canFloat: true,
    content: <RouteWidget />,
    layouts: { standard: { location: StagePanelLocation.Right, section: StagePanelSection.Start } },
  },
  {
    id: "b12.unknowns",
    label: "Unknowns",
    canFloat: true,
    content: <UnknownsWidget />,
    layouts: { standard: { location: StagePanelLocation.Right, section: StagePanelSection.Start } },
  },
  {
    id: "b12.review",
    label: "Review",
    canFloat: true,
    content: <ReviewWidget />,
    layouts: { standard: { location: StagePanelLocation.Right, section: StagePanelSection.Start } },
  },
];

export class TwinWidgetsProvider implements UiItemsProvider {
  public readonly id = "b12.twinWidgets";
  public getWidgets(): ReadonlyArray<Widget> {
    return TWIN_WIDGETS;
  }
}

/** The viewer's default frontstage starts with the left panel collapsed; open it so the Inspector is visible. */
export function openTwinPanels(): void {
  const fs = UiFramework.frontstages.activeFrontstageDef;
  const left = fs?.leftPanel;
  if (!left) return;
  if (left.panelState !== StagePanelState.Open) left.panelState = StagePanelState.Open;
  if (!left.size || left.size < 320) left.size = 340;
  fs?.findWidgetDef("b12.inspector")?.setWidgetState(WidgetState.Open);
  fs?.findWidgetDef("b12.layers")?.setWidgetState(WidgetState.Open);
}

/** Bring a twin widget's tab to the front (used by banner links and tests). */
export function showTwinWidget(id: string): void {
  UiFramework.frontstages.activeFrontstageDef?.findWidgetDef(id)?.setWidgetState(WidgetState.Open);
}
