import { test } from "node:test";
import assert from "node:assert/strict";
import { launchApp, waitForView, shot } from "./harness.mjs";

const selectTwin = (page, pick) => page.evaluate((pickSrc) => {
  const s = window.__b12.twinStore.state;
  const twinId = new Function("d", `return (${pickSrc})(d)`)(s.data);
  const id = s.ids.byTwin.get(twinId);
  s.iModel.selectionSet.replace(id);
  return id;
}, pick.toString());

test("clicking the peak reading shows ±67.9 µSv/h (k=1)", async () => {
  const t = await launchApp();
  try {
    await waitForView(t.page, "v002");
    await selectTwin(t.page, (d) => d.readings.reduce((a, b) => (a.v > b.v ? a : b)).id);
    const panel = t.page.locator(".b12-inspector");
    await panel.getByText("1338.6 µSv/h").first().waitFor({ timeout: 20000 });
    assert.match(await panel.textContent(), /±\s*67\.9 µSv\/h \(k=1\)/);
    await shot(t.page, "m1-inspector-reading");
  } finally { await t.close(); }
});

test("asset selection shows dtw properties, duplicate legacy tag and linked records", async () => {
  const t = await launchApp();
  try {
    await waitForView(t.page, "v002");
    await selectTwin(t.page, (d) => d.assets.find((a) => a.code === "AS-PR-02-T002").asset_id);
    const panel = t.page.locator(".b12-inspector");
    await panel.getByText("Readings within 1 m of the asset").first().waitFor({ timeout: 20000 });
    await panel.getByText(/Records \(\d+\)/).first().waitFor({ timeout: 20000 });
    await t.page.getByText("Max dose nearby (µSv/h)").first().waitFor({ timeout: 30000 });
    await shot(t.page, "m1-inspector");
    await selectTwin(t.page, (d) => { const ids = d.legacy_ids.filter((l) => l.value === "V-2110"); return ids[0].object_id; });
    await panel.getByText("duplicate").first().waitFor({ timeout: 20000 });
  } finally { await t.close(); }
});
