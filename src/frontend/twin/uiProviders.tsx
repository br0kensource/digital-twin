import {
  ViewerContentToolsProvider,
  ViewerNavigationToolsProvider,
  ViewerStatusbarItemsProvider,
} from "@itwin/desktop-viewer-react";
import { MeasureToolsUiItemsProvider } from "@itwin/measure-tools-react";
import {
  AncestorsNavigationControls,
  CopyPropertyTextContextMenuItem,
  createPropertyGrid,
  ShowHideEmptyValuesSettingsMenuItem,
} from "@itwin/property-grid-react";
import { CategoriesTreeComponent, createTreeWidget, ModelsTreeComponent } from "@itwin/tree-widget-react";

import { unifiedSelectionStorage } from "../../selectionStorage";

/** Standard iTwin viewer UI: model/category trees, property grid, measure + section/clip tools. */
export const standardUiProviders = () => [
  new ViewerNavigationToolsProvider(),
  new ViewerContentToolsProvider({ vertical: { measureGroup: false } }),
  new ViewerStatusbarItemsProvider(),
  {
    id: "TreeWidgetUIProvider",
    getWidgets: () => [
      createTreeWidget({
        trees: [
          {
            id: ModelsTreeComponent.id,
            getLabel: () => ModelsTreeComponent.getLabel(),
            render: (props) => (
              <ModelsTreeComponent
                getSchemaContext={(iModel) => iModel.schemaContext}
                density={props.density}
                selectionStorage={unifiedSelectionStorage}
                selectionMode={"extended"}
                onPerformanceMeasured={props.onPerformanceMeasured}
                onFeatureUsed={props.onFeatureUsed}
              />
            ),
          },
          {
            id: CategoriesTreeComponent.id,
            getLabel: () => CategoriesTreeComponent.getLabel(),
            render: (props) => (
              <CategoriesTreeComponent
                getSchemaContext={(iModel) => iModel.schemaContext}
                density={props.density}
                selectionStorage={unifiedSelectionStorage}
                onPerformanceMeasured={props.onPerformanceMeasured}
                onFeatureUsed={props.onFeatureUsed}
              />
            ),
          },
        ],
      }),
    ],
  },
  {
    id: "PropertyGridUIProvider",
    getWidgets: () => [
      createPropertyGrid({
        selectionStorage: unifiedSelectionStorage,
        autoExpandChildCategories: true,
        ancestorsNavigationControls: (props) => <AncestorsNavigationControls {...props} />,
        contextMenuItems: [(props) => <CopyPropertyTextContextMenuItem {...props} />],
        settingsMenuItems: [(props) => <ShowHideEmptyValuesSettingsMenuItem {...props} persist={true} />],
      }),
    ],
  },
  new MeasureToolsUiItemsProvider(),
];
