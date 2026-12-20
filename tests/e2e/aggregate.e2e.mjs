import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { appRoot, launchApp, setLayers, shot, showWidget, standardView, waitForView } from "./harness.mjs";

const state = (page) => page.evaluate(() => {
  const s = window.__b12.twinStore.state;
  return { tag: s.current?.tag, view: s.view, aggregate: !!s.data?.meta.aggregate, readings: s.data?.readings.length };
});
const waitAggregate = (page, on) =>
  page.waitForFunction((want) => { const d = window.__b12.twinStore.state.data; return !!d && !!d.meta.aggregate === want; }, on, { timeout: 120000 });

test("aggregate view: opens the combined twin, labels its approval honestly, and goes back", async () => {
  const t = await launchApp();
  try {
    await waitForView(t.page, "v002");
    await t.page.getByRole("button", { name: "Aggregate", exact: true }).click();
    await waitAggregate(t.page, true);
    assert.deepEqual(await state(t.page), { tag: "v002", view: "aggregate", aggregate: true, readings: 552 });
    const banner = await t.page.locator(".b12-banner").textContent();
    assert.match(banner, /Aggregate through v002: 2 surveys combined/);
    assert.match(banner, /pending review \(v002\)/);
    // the route planner names why it is review-only
    await showWidget(t.page, "b12.route");
    assert.match(await t.page.locator(".b12-route").textContent(), /FOR REVIEW ONLY — the aggregate includes surveys not approved for planning use \(v002\)/);
    // data age: enabled only in the aggregate, with a legend from the oldest to the newest survey
    await showWidget(t.page, "b12.layers");
    const age = t.page.getByLabel(/Data age/);
    assert.equal(await age.isDisabled(), false);
    await age.check();
    await t.page.locator(".b12-agelabels").waitFor({ timeout: 10000 });
    assert.equal(await t.page.locator(".b12-agelabels").textContent(), "v001 (oldest)v002 (newest)");
    await setLayers(t.page, { pointCloud: false });
    await standardView(t.page, 0);
    await shot(t.page, "m6-aggregate-age");
    // back to the snapshot alone
    await t.page.getByRole("button", { name: "Show v002 only" }).click();
    await waitAggregate(t.page, false);
    assert.equal((await state(t.page)).view, "snapshot");
    assert.equal(await t.page.getByLabel(/Data age/).isDisabled(), true);
  } finally { await t.close(); }
});

test("the first snapshot has no aggregate; the changes note says why nothing is drawn", async () => {
  const t = await launchApp({ env: { B12_SNAPSHOT: "v001", B12_VIEW: "aggregate" } });
  try {
    await waitForView(t.page, "v001");
    assert.equal(await t.page.getByRole("button", { name: "Aggregate", exact: true }).isDisabled(), true);
    assert.equal((await state(t.page)).aggregate, false);
    await showWidget(t.page, "b12.layers");
    assert.match(await t.page.getByTestId("changes-note").textContent(), /v001 is the first snapshot: nothing to compare with/);
    // the Aggregate preference is kept: moving on to v002 opens its aggregate
    await t.page.getByRole("button", { name: /^v002/ }).click();
    await waitAggregate(t.page, true);
    assert.equal((await state(t.page)).tag, "v002");
  } finally { await t.close(); }
});

test("changes layer explains the diff and is drawn over the other layers", async () => {
  const t = await launchApp();
  try {
    await waitForView(t.page, "v002");
    await showWidget(t.page, "b12.layers");
    assert.match(await t.page.getByTestId("changes-note").textContent(), /^v001 → v002: 51 of 753 dose cells measured in both changed significantly/);
    await setLayers(t.page, { changes: true });
    await standardView(t.page, 0);
    await t.page.waitForTimeout(1000);
    await shot(t.page, "m5-changes-overlay");
  } finally { await t.close(); }
});

// Needs a dataset with many snapshots: bash tools/run-twin.sh ../examples/example_2 --no-run
const many = path.join(appRoot, "out", "example_2", "imodels");
test("many snapshots scroll inside the bar and the selected one stays in view", { skip: !fs.existsSync(many) && "out/example_2 not built" }, async () => {
  const t = await launchApp({ env: { B12_BUNDLE_DIR: path.join(appRoot, "..", "examples", "example_2"), B12_IMODELS_DIR: many } });
  try {
    await waitForView(t.page);
    await t.page.waitForTimeout(1000);
    const m = await t.page.evaluate(() => {
      const n = document.querySelector(".b12-snaps"), a = n.querySelector(".b12-snap.on").getBoundingClientRect(), r = n.getBoundingClientRect();
      return { scrolls: n.scrollWidth > n.clientWidth, pageOverflow: document.documentElement.scrollWidth > window.innerWidth,
        activeVisible: a.left >= r.left - 1 && a.right <= r.right + 1, titleH: document.querySelector(".b12-title").getBoundingClientRect().height };
    });
    assert.deepEqual({ ...m, titleH: m.titleH < 24 }, { scrolls: true, pageOverflow: false, activeVisible: true, titleH: true });
    // the mouse wheel scrolls the strip sideways
    const before = await t.page.evaluate(() => document.querySelector(".b12-snaps").scrollLeft);
    await t.page.locator(".b12-snaps").hover();
    await t.page.mouse.wheel(0, -400);
    await t.page.waitForTimeout(300);
    assert.ok(await t.page.evaluate(() => document.querySelector(".b12-snaps").scrollLeft) < before);
  } finally { await t.close(); }
});
