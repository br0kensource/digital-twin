import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { appRoot, launchApp, waitForView, shot, showWidget, setLayers, standardView } from "./harness.mjs";

/** Temp bundle with just what the app writes/reads beside the .bim files (never touches the real bundle). */
function tempBundle() {
  const src = path.join(path.resolve(process.env.B12_EXAMPLES_DIR ?? path.join(appRoot, "..", "examples")), "example_1"), dst = fs.mkdtempSync(path.join(os.tmpdir(), "b12-bundle-"));
  fs.copyFileSync(path.join(src, "dataset.json"), path.join(dst, "dataset.json"));
  for (const tag of fs.readdirSync(path.join(src, "snapshots"))) {
    fs.mkdirSync(path.join(dst, "snapshots", tag), { recursive: true });
    for (const f of ["metadata.json", "approvals.jsonl", "approvals.head"]) fs.copyFileSync(path.join(src, "snapshots", tag, f), path.join(dst, "snapshots", tag, f));
  }
  return dst;
}

test("checklist-gated approval of v002 appends a verifiable entry and clears the banner", async () => {
  const bundle = tempBundle();
  const t = await launchApp({ env: { B12_BUNDLE_DIR: bundle } });
  try {
    await waitForView(t.page, "v002");
    await showWidget(t.page, "b12.review");
    const w = t.page.locator(".b12-review");
    await w.getByText("51 of 753 changed significantly").waitFor({ timeout: 20000 });
    await w.getByText("hash chain verified").waitFor();
    await w.getByRole("button", { name: "Show changes" }).click();
    await setLayers(t.page, { pointCloud: false, doseField: false, rooms: false });
    await standardView(t.page, 0);
    await shot(t.page, "m5-changes");

    const approve = w.getByRole("button", { name: "Approve snapshot" });
    assert.equal(await approve.isDisabled(), true);
    await w.getByLabel("Reviewer").fill("Zoë Tester (SYNTHETIC reviewer)");
    for (const name of ["Coverage adequate", "Changes since parent", "Instruments in calibration"]) await w.getByLabel(new RegExp(name)).check();
    assert.equal(await approve.isDisabled(), true, "needs all four checks");
    await w.getByLabel(/Dose anomalies/).check();
    assert.equal(await approve.isDisabled(), false);
    await shot(t.page, "m5-review");
    const camBefore = await t.page.evaluate(() => window.__b12.IModelApp.viewManager.selectedView.view.getRotation().toJSON());
    await approve.click();

    await t.page.locator(".b12-snaps").getByText("Approved").nth(1).waitFor({ timeout: 20000 });
    assert.equal(await t.page.locator(".b12-banner").count(), 0);
    await w.getByText(/approved by Zoë Tester/).waitFor();
    const camAfter = await t.page.evaluate(() => window.__b12.IModelApp.viewManager.selectedView.view.getRotation().toJSON());
    assert.deepEqual(camAfter, camBefore, "approving must not reset the user's view");
    const out = execFileSync("python3", [path.join(appRoot, "tools/verify_approvals.py"), path.join(bundle, "snapshots/v002")]).toString();
    assert.match(out, /^OK 1 entries head=[0-9a-f]{64}/);
    const entry = JSON.parse(fs.readFileSync(path.join(bundle, "snapshots/v002/approvals.jsonl"), "utf8"));
    assert.equal(entry.prev_entry_sha256, "");
    assert.equal(entry.manifest_sha256, JSON.parse(fs.readFileSync(path.join(bundle, "dataset.json"), "utf8")).snapshots[1].manifest_sha256);
    await shot(t.page, "m5-approved");
  } finally { await t.close(); fs.rmSync(bundle, { recursive: true, force: true }); }
});

test("read-only bundle disables sign-off with the reason", { skip: process.getuid?.() === 0 && "running as (namespace) root: permission bits are bypassed" }, async () => {
  const bundle = tempBundle();
  fs.chmodSync(path.join(bundle, "snapshots", "v002"), 0o555);
  const t = await launchApp({ env: { B12_BUNDLE_DIR: bundle } });
  try {
    await waitForView(t.page, "v002");
    await showWidget(t.page, "b12.review");
    await t.page.locator(".b12-review").getByText(/Sign-off unavailable: .*read-only/).waitFor({ timeout: 20000 });
  } finally {
    await t.close();
    fs.chmodSync(path.join(bundle, "snapshots", "v002"), 0o755);
    fs.rmSync(bundle, { recursive: true, force: true });
  }
});
