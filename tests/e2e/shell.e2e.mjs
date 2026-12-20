import { test } from "node:test";
import assert from "node:assert/strict";
import { launchApp, waitForView, shot } from "./harness.mjs";

test("switches snapshots, shows badge and banner, stays offline", async () => {
  const t = await launchApp();
  try {
    await waitForView(t.page, "v002");
    await t.page.getByText("SYNTHETIC DATA").first().waitFor();
    assert.match(await t.page.textContent(".b12-banner"), /pending human review/);
    assert.match(await t.page.evaluate(() => window.__b12.twinStore.state.iModel.name), /snapshot v002/);
    await t.page.locator(".b12-snaps").getByRole("button", { name: /v001/ }).click();
    await waitForView(t.page, "v001");
    assert.equal(await t.page.locator(".b12-banner").count(), 0);
    assert.equal(await t.page.evaluate(() => window.__b12.IModelApp.viewManager.selectedView.viewFlags.backgroundMap), false);
    const tools = await t.page.evaluate(() => [!!window.__b12.IModelApp.tools.find("ViewClip.ByPlane"), window.__b12.IModelApp.tools.getToolList().filter((x) => /measure/i.test(x.toolId)).length]);
    assert.equal(tools[0], true);
    assert.ok(tools[1] > 0);
    assert.deepEqual(await t.blocked(), []);
    await shot(t.page, "m1-shell");
  } finally { await t.close(); }
});
