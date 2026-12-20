import { test } from "node:test";
import assert from "node:assert/strict";
import { launchApp, waitForView, shot, showWidget, setLayers, standardView } from "./harness.mjs";

test("unknowns widget reports 8 findings on v002 and overlays the GA drawing", async () => {
  const t = await launchApp();
  try {
    await waitForView(t.page, "v002");
    await showWidget(t.page, "b12.unknowns");
    const w = t.page.locator(".b12-unknowns");
    await w.getByText("8 findings").waitFor({ timeout: 20000 });
    const text = await w.textContent();
    assert.match(text, /Legacy tag V-2110 is mapped to 2 objects/);
    assert.match(text, /GA position of V-2103 is 0\.92 m/);
    await w.getByRole("button", { name: "Overlay GA drawing" }).click();
    await setLayers(t.page, { pointCloud: false, rooms: false });
    await standardView(t.page, 0);
    assert.equal(await t.page.evaluate(() => window.__b12.twinStore.state.layers.gaOverlay), true);
    await shot(t.page, "m4-unknowns");
  } finally { await t.close(); }
});
