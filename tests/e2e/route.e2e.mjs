import { test } from "node:test";
import assert from "node:assert/strict";
import { launchApp, setLayers, waitForView, shot, showWidget, standardView } from "./harness.mjs";

test("route on v002 reproduces the MVP regression and is labelled for review only", async () => {
  const t = await launchApp();
  try {
    await waitForView(t.page, "v002");
    await showWidget(t.page, "b12.route");
    const w = t.page.locator(".b12-route");
    // demo button: robot entry → beside the asset at the peak reading (AS-PR-02-T002 on v002)
    await w.getByRole("button", { name: /Demo: entrance/ }).click();
    await w.locator(".b12-route-summary").waitFor({ timeout: 20000 });
    assert.match(await w.textContent(), /beside AS-PR-02-T002/);
    // MVP regression: corridor entrance (0.6, 12.2) → 0.6 m in front of cabinet AS-PR-02-C003
    await t.page.evaluate(() => {
      const s = window.__b12.twinStore, cab = s.state.data.assets.find((x) => x.code === "AS-PR-02-C003");
      s.setState({ route: { picking: false, speed: s.state.route.speed, taskMin: s.state.route.taskMin, a: [0.6, 12.2], b: [cab.x_max + 0.6, cab.centroid_y] } });
    });
    await w.getByRole("spinbutton").first().fill("0.9"); // any edit recomputes the route from the new A/B
    await w.getByRole("spinbutton").first().fill("0.8");
    await t.page.waitForFunction(() => /cuts transit dose by 69%/.test(document.querySelector(".b12-route-summary")?.textContent ?? ""), null, { timeout: 10000 });
    const text = await w.textContent();
    assert.match(text, /cuts transit dose by 69%/);
    assert.match(text, /6\.7 m extra walking/);
    assert.match(text, /FOR REVIEW ONLY/);
    assert.match(text, /Illustrative only: ambient dose rate at 0\.5 m detector height/);
    await setLayers(t.page, { doseField: true, pointCloud: false, rooms: false });
    await standardView(t.page, 0);
    await shot(t.page, "m4-route");
    // picking off the floor gives an error card, not a crash
    await t.page.evaluate(() => { const s = window.__b12.twinStore; s.setState({ route: { ...s.state.route, a: [-5, -5], b: [1, 12] } }); });
    await w.getByRole("spinbutton").first().fill("0.9");
    await w.getByText("Start or end is not on surveyed floor in this snapshot.").waitFor({ timeout: 10000 });
  } finally { await t.close(); }
});

test("approved snapshot drops the review-only label", async () => {
  const t = await launchApp({ env: { B12_SNAPSHOT: "v001" } });
  try {
    await waitForView(t.page, "v001");
    await showWidget(t.page, "b12.route");
    await t.page.locator(".b12-route").getByRole("button", { name: /Demo: entrance/ }).click();
    await t.page.locator(".b12-route-summary").waitFor({ timeout: 20000 });
    assert.doesNotMatch(await t.page.locator(".b12-route").textContent(), /FOR REVIEW ONLY/);
  } finally { await t.close(); }
});
