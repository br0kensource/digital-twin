// Drives the built Electron app (lib/backend/main.js + dist/) through playwright-core.
import { _electron } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const electronPath = path.join(appRoot, "node_modules", "electron", "dist", "electron");
// B12_E2E_EXECUTABLE=<packaged app binary> runs the tests against an electron-builder build instead of lib/backend/main.js
const packagedApp = process.env.B12_E2E_EXECUTABLE;

export async function launchApp({ env = {}, userData: keepUserData } = {}) {
  // Fresh profile each run: AppUI persists widget layout in userData, which would make tests order-dependent.
  // Pass userData to reuse a profile across launches (it is then left for the caller to delete).
  const userData = keepUserData ?? fs.mkdtempSync(path.join(os.tmpdir(), "b12-e2e-"));
  const app = await _electron.launch({
    executablePath: packagedApp ?? electronPath,
    args: [...(packagedApp ? [] : [path.join(appRoot, "lib", "backend", "main.js")]), "--no-sandbox", `--user-data-dir=${userData}`],
    cwd: appRoot,
    env: { ...process.env, ...env, NODE_ENV: "production" },
    timeout: 120000,
  });
  const page = await app.firstWindow({ timeout: 120000 });
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_UNEXPECTED/.test(m.text())) process.stderr.write(`[renderer] ${m.text()}\n`); });
  return {
    app,
    page,
    blocked: () => app.evaluate(() => [...(globalThis.__b12Blocked ?? ["<offline guard not installed>"])]),
    close: async () => { await app.close(); if (!keepUserData) fs.rmSync(userData, { recursive: true, force: true }); },
  };
}

/** Wait until a viewport with an open iModel exists (and, when tag is given, the twin store has that snapshot loaded). */
export async function waitForView(page, tag) {
  await page.waitForFunction(
    (t) => {
      const b = window.__b12;
      const vp = b?.IModelApp?.viewManager?.selectedView;
      if (!vp?.iModel) return false;
      if (!t) return true;
      const s = b.twinStore?.state;
      return s?.current?.tag === t && !!s?.data && s?.iModel === vp.iModel;
    },
    tag,
    { timeout: 120000, polling: 250 },
  );
  await page.waitForTimeout(1500);
}

export async function shot(page, name) {
  const dir = path.join(appRoot, "docs", "screenshots");
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

/** Standard view (0 = Top, 6 = Iso, 7 = RightIso) framed on the project extents, camera off for Top. */
export async function standardView(page, standardViewId = 0) {
  await page.evaluate((sv) => {
    const vp = window.__b12.IModelApp.viewManager.selectedView;
    if (sv === 0) vp.turnCameraOff();
    vp.view.setStandardRotation(sv);
    vp.zoomToVolume(vp.iModel.projectExtents, { marginPercent: { left: 0.02, right: 0.02, top: 0.02, bottom: 0.02 } });
    vp.synchWithView();
  }, standardViewId);
  await page.waitForTimeout(2500);
}

export async function showWidget(page, id) {
  await page.evaluate((w) => window.__b12.showWidget(w), id);
  await page.waitForTimeout(500);
}

/** Set layer flags directly in the twin store (UI toggling itself is covered by dose.e2e). */
export async function setLayers(page, patch) {
  await page.evaluate((p) => { const s = window.__b12.twinStore; s.setState({ layers: { ...s.state.layers, ...p } }); }, patch);
  await page.waitForTimeout(800);
}
