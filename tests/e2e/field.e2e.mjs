import { test } from "node:test";
import assert from "node:assert/strict";
import { launchApp, waitForView, shot, standardView } from "./harness.mjs";

test("dose field and hotspot tooltip", async () => {
  const t = await launchApp();
  try {
    await waitForView(t.page, "v002");
    const hs = await t.page.evaluate(() => window.__b12.hooks.decorators.hotspots.hotspots.map((h) => ({ id: h.id, v: h.r.v })));
    assert.deepEqual(hs.map((h) => h.v), [1338.6, 262, 134.4, 110]);
    const tip = await t.page.evaluate((id) => window.__b12.hooks.decorators.hotspots.tooltipText(id), hs[0].id);
    assert.match(tip, /1338\.6 µSv\/h/);
    assert.match(tip, /AS-PR-02-T002/);
    // hide the point cloud-free elements that would cover the floor so the field reads clearly
    await t.page.getByLabel("Rooms", { exact: true }).uncheck();
    await standardView(t.page, 0);
    await shot(t.page, "m2-field");
    await t.page.getByLabel("Coverage map (replaces dose field)").check();
    await t.page.waitForTimeout(1500);
    await shot(t.page, "m2-coverage");
  } finally { await t.close(); }
});
