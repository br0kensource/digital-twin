import { test } from "node:test";
import assert from "node:assert/strict";
import { launchApp, waitForView, shot } from "./harness.mjs";

test("dose colours and layer toggles", async () => {
  const t = await launchApp();
  try {
    await waitForView(t.page, "v002");
    const r = await t.page.evaluate(() => {
      const s = window.__b12.twinStore.state, h = window.__b12.hooks;
      const top = s.data.readings.reduce((a, b) => (a.v > b.v ? a : b));
      const c = h.overrides.colorFor(s.ids.byTwin.get(top.id));
      return { rgb: c ? [c.colors.r, c.colors.g, c.colors.b] : null, readingsCat: h.categoryIds.get("Dose readings") };
    });
    // MVP ramp for 1338.6 µSv/h: t = 0.9621 in the [0.88 → 1] stop segment
    const t01 = (Math.log10(1338.6) - Math.log10(0.05)) / (Math.log10(2000) - Math.log10(0.05)), f = (t01 - 0.88) / 0.12;
    const expected = [232 + 23 * f, 82 - 22 * f, 70 + 70 * f].map(Math.round);
    assert.deepEqual(r.rgb, expected);
    await shot(t.page, "m2-dose");
    await t.page.getByLabel("Individual readings").uncheck();
    await t.page.waitForTimeout(500);
    assert.equal(await t.page.evaluate((cat) => window.__b12.IModelApp.viewManager.selectedView.view.viewsCategory(cat), r.readingsCat), false);
    await t.page.getByLabel("Individual readings").check();
    await t.page.waitForTimeout(500);
    assert.equal(await t.page.evaluate((cat) => window.__b12.IModelApp.viewManager.selectedView.view.viewsCategory(cat), r.readingsCat), true);
  } finally { await t.close(); }
});
