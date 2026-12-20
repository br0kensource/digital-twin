/*---------------------------------------------------------------------------------------------
* Copyright (c) Bentley Systems, Incorporated. All rights reserved.
* See LICENSE.md in the project root for license terms and full copyright notice.
*--------------------------------------------------------------------------------------------*/

import { IModelApp } from "@itwin/core-frontend";
import { type DesktopInitializerParams, useDesktopViewerInitializer } from "@itwin/desktop-viewer-react";
import { SvgIModelLoader } from "@itwin/itwinui-illustrations-react";
import { PageLayout } from "@itwin/itwinui-layouts-react";
import { Flex, ThemeProvider } from "@itwin/itwinui-react";
import { MeasurementActionToolbar, MeasureTools } from "@itwin/measure-tools-react";
import { PropertyGridManager } from "@itwin/property-grid-react";
import { TreeWidget } from "@itwin/tree-widget-react";
import { useCallback, useMemo } from "react";
import { HashRouter, Outlet, Route, Routes } from "react-router-dom";

import { viewerRpcs } from "../../common/ViewerConfig";
import { unifiedSelectionStorage } from "../../selectionStorage";
import { TwinRoute } from "../twin/TwinRoute";
import { twinStore } from "../twin/TwinStore";
import { ChangesDecorator } from "../twin/decorators/ChangesDecorator";
import { DoseFieldDecorator } from "../twin/decorators/DoseFieldDecorator";
import { HotspotDecorator } from "../twin/decorators/HotspotDecorator";
import { PointCloudDecorator } from "../twin/decorators/PointCloudDecorator";
import { RouteDecorator } from "../twin/decorators/RouteDecorator";
import { PickRouteTool } from "../twin/tools/PickRouteTool";
import { installTwinViewport, registerTwinDecorator } from "../twin/viewportHooks";
import { showTwinWidget } from "../twin/widgets/TwinWidgetsProvider";

declare global {
  interface Window {
    __b12?: Record<string, unknown>;
  }
}

const App = () => {
  window.ITWIN_VIEWER_HOME = window.location.origin;

  const onIModelAppInit = useCallback(async () => {
    await TreeWidget.initialize();
    await PropertyGridManager.initialize();
    await MeasureTools.startup();
    MeasurementActionToolbar.setDefaultActionProvider();
    registerTwinDecorator("pointCloud", () => new PointCloudDecorator());
    registerTwinDecorator("doseField", () => new DoseFieldDecorator());
    registerTwinDecorator("hotspots", () => new HotspotDecorator());
    registerTwinDecorator("route", () => new RouteDecorator());
    registerTwinDecorator("changes", () => new ChangesDecorator());
    IModelApp.tools.register(PickRouteTool, "iTwinDesktopViewer");
    const uninstall = new Map<unknown, () => void>();
    IModelApp.viewManager.onViewOpen.addListener((vp) => uninstall.set(vp, installTwinViewport(vp)));
    IModelApp.viewManager.onViewClose.addListener((vp) => { uninstall.get(vp)?.(); uninstall.delete(vp); });
    window.__b12 = { ...(window.__b12 ?? {}), IModelApp, twinStore, showWidget: showTwinWidget };
  }, []);

  // Fully offline (build brief rule 1): no client id, no sign-in, no performance telemetry.
  const desktopInitializerProps = useMemo<DesktopInitializerParams>(
    () => ({
      clientId: "",
      rpcInterfaces: viewerRpcs,
      additionalI18nNamespaces: ["iTwinDesktopViewer"],
      enablePerformanceMonitors: false,
      selectionStorage: unifiedSelectionStorage,
      onIModelAppInit,
    }),
    [onIModelAppInit]
  );

  const initialized = useDesktopViewerInitializer(desktopInitializerProps);

  return (
    <ThemeProvider theme="dark" style={{ height: "100%" }}>
      {initialized ? (
        <HashRouter>
          <PageLayout>
            <Routes>
              <Route element={<PageLayout.Content><Outlet /></PageLayout.Content>}>
                <Route path="/" element={<TwinRoute />} />
              </Route>
            </Routes>
          </PageLayout>
        </HashRouter>
      ) : (
        <Flex justifyContent="center" style={{ height: "100%" }}>
          <SvgIModelLoader data-testid="loader-wrapper" style={{ height: "64px", width: "64px" }} />
        </Flex>
      )}
    </ThemeProvider>
  );
};

export default App;
