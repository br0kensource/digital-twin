import { test } from "node:test";
import assert from "node:assert/strict";
import { launchApp, setLayers, waitForView } from "./harness.mjs";

/** Screen position of an active asset well inside the viewport. */
async function assetOnScreen(page) {
  return page.evaluate(() => {
    const { IModelApp, twinStore } = window.__b12; const s = twinStore.state, vp = IModelApp.viewManager.selectedView;
    const r = vp.canvas.getBoundingClientRect();
    for (const a of s.data.assets.filter((x) => x.active)) {
      const p = vp.worldToView({ x: a.centroid_x, y: a.centroid_y, z: a.z_max - 0.1 });
      if (p.x > 80 && p.x < r.width - 80 && p.y > 80 && p.y < r.height - 80) return { code: a.code, id: a.asset_id, x: r.left + p.x, y: r.top + p.y };
    }
  });
}

test("real mouse picks reach assets inside rooms (room volumes must not block locate)", async () => {
  const t = await launchApp();
  try {
    await waitForView(t.page, "v002");
    await setLayers(t.page, { pointCloud: false, doseField: false, rooms: true });
    const a = await assetOnScreen(t.page);
    assert.ok(a, "an asset is on screen");
    await t.page.mouse.move(a.x + 6, a.y + 6);
    await t.page.mouse.move(a.x, a.y);
    await t.page.waitForTimeout(2500);
    const tips = await t.page.evaluate(() => [...document.querySelectorAll("[class*='tooltip'], [class*='Tooltip']")].map((e) => e.innerText ?? "").join(" | "));
    assert.doesNotMatch(tips, /locate turned off/);
    assert.match(tips, new RegExp(a.code));
    await t.page.mouse.click(a.x, a.y);
    await t.page.waitForTimeout(1500);
    const sel = await t.page.evaluate(() => window.__b12.twinStore.state.selection);
    assert.equal(sel?.twinId, a.id);
  } finally { await t.close(); }
});
