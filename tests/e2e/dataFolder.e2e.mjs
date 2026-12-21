// File → Open data folder…: build a twin from a raw survey folder inside the app (no Python), then reopen it from cache.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { appRoot, launchApp, shot, waitForView } from "./harness.mjs";

const examples = path.resolve(process.env.B12_EXAMPLES_DIR ?? path.join(appRoot, "..", "examples"));
const folder = path.join(examples, "example_1");
// no env overrides: the app decides what to show from the opened folder
const env = { B12_BUNDLE_DIR: "", B12_IMODELS_DIR: "", B12_SNAPSHOT: "", B12_VIEW: "" };

/** Make the native folder picker return `dir` (the dialog cannot be driven from playwright). */
const pickFolder = (t, dir) => t.app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, dir);

test("opens a raw survey data folder, builds it, and reopens it on the next start", { skip: !fs.existsSync(path.join(folder, "dataset.json")) && "example_1 not found" }, async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "b12-e2e-df-"));
  try {
    let t = await launchApp({ env, userData });
    try {
      // whatever the dev default shows (nothing in an installed app, B12 if ./imodels was built), the bar has the button
      await t.page.locator(".b12-bar").getByRole("button", { name: "Open data folder…" }).waitFor({ timeout: 120000 });
      if (await t.page.locator(".b12-empty").count()) {
        await t.page.evaluate(() => document.fonts.ready);
        await shot(t.page, "df-1-empty");
      }

      // a folder that is not survey data: clear message, nothing built
      await pickFolder(t, appRoot);
      await t.page.locator(".b12-bar").getByRole("button", { name: "Open data folder…" }).click();
      await t.page.locator(".b12-banner.bad").waitFor();
      assert.match(await t.page.textContent(".b12-banner.bad"), /not a survey data folder: dataset\.json is missing/);

      await pickFolder(t, folder);
      await t.page.locator(".b12-banner.bad").getByRole("button", { name: "Choose another folder" }).click();
      await t.page.locator(".b12-build").waitFor({ timeout: 30000 });
      await t.page.evaluate(() => document.fonts.ready);
      await shot(t.page, "df-2-building");
      await t.page.waitForFunction((f) => { const d = window.__b12.twinStore.state.dataFolder; return d?.source === "opened" && d.folder === f && !d.building; }, folder, { timeout: 300000, polling: 250 });
      await waitForView(t.page, "v002");
      assert.equal(await t.page.locator(".b12-build").count(), 0);
      assert.equal(await t.page.locator(".b12-banner.bad").count(), 0);
      const df = await t.page.evaluate(() => window.__b12.twinStore.state.dataFolder);
      assert.equal(df.source, "opened");
      assert.equal(df.folder, folder);
      assert.match(await t.page.textContent(".b12-title"), /example_1/);
      assert.deepEqual((await t.page.evaluate(() => window.__b12.twinStore.state.snapshots.map((s) => [s.tag, !!s.aggregateBimPath]))), [["v001", false], ["v002", true]]);
      await t.page.evaluate(() => window.__b12.twinStore.setView("aggregate"));
      await waitForView(t.page, "v002");
      assert.match(await t.page.evaluate(() => window.__b12.twinStore.state.iModel.name), /aggregate through v002/);
      await shot(t.page, "df-3-opened");
      assert.deepEqual(await t.blocked(), []);
    } finally { await t.close(); }

    // next start: the same folder comes back from the cached build, without a rebuild
    t = await launchApp({ env, userData });
    try {
      await waitForView(t.page, "v002");
      const df = await t.page.evaluate(() => window.__b12.twinStore.state.dataFolder);
      assert.equal(df.source, "opened");
      assert.equal(df.folder, folder);
      const builds = fs.readdirSync(path.join(userData, "twins")).filter((d) => !d.startsWith(".") && !d.endsWith(".json"))
        .flatMap((k) => fs.readdirSync(path.join(userData, "twins", k)).filter((d) => d.startsWith("build-")));
      assert.equal(builds.length, 1, `one cached build, got ${builds.join(", ")}`);
      assert.deepEqual(await t.blocked(), []);
    } finally { await t.close(); }
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
  }
});
