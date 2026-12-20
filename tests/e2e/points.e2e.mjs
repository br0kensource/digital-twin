import { test } from "node:test";
import assert from "node:assert/strict";
import { launchApp, waitForView, shot, standardView } from "./harness.mjs";

test("point cloud lines up with rooms; colour mode rebuilds the graphic", async () => {
  const t = await launchApp();
  try {
    await waitForView(t.page, "v002");
    assert.ok(await t.page.evaluate(() => window.__b12.twinStore.state.data.points.n > 100000));
    await t.page.getByLabel("Interpolated dose field").uncheck();
    await standardView(t.page, 0);
    await shot(t.page, "m3-points-top");
    await standardView(t.page, 7);
    await shot(t.page, "m3-points-oblique");
    const before = await t.page.evaluate(() => window.__b12.hooks.decorators.pointCloud.key);
    await t.page.getByRole("button", { name: "Room" }).click();
    await t.page.waitForTimeout(1500);
    const after = await t.page.evaluate(() => window.__b12.hooks.decorators.pointCloud.key);
    assert.match(before, /\|dose\|2\.2$/);
    assert.match(after, /\|room\|2\.2$/);
    await shot(t.page, "m3-points-room");
  } finally { await t.close(); }
});
