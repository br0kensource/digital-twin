import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ApprovalDecision } from "../src/common/TwinIpc";
import { appendApproval, canonicalJson, readApprovalLog, sha256Hex } from "../src/backend/approvals";
import { bundleDir } from "./fixtures";

const ds = JSON.parse(fs.readFileSync(path.join(bundleDir, "dataset.json"), "utf8"));
const ctx = { manifestSha256: ds.snapshots.find((s: any) => s.version === 2).manifest_sha256, syntheticNotice: ds.synthetic_notice };
const dec: ApprovalDecision = { status: "approved", reviewer: "Test Reviewer", comment: "" };
const tmpCopy = (tag: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `b12-appr-${tag}-`));
  for (const f of ["approvals.jsonl", "approvals.head"]) fs.copyFileSync(path.join(bundleDir, "snapshots", tag, f), path.join(d, f));
  return d;
};
const py = (code: string, input: string) => execFileSync("python3", ["-c", code], { input }).toString();

test("v001 existing line hashes to approvals.head", () => {
  const line = fs.readFileSync(path.join(bundleDir, "snapshots/v001/approvals.jsonl"), "utf8");
  expect(sha256Hex(line)).toBe("f6b7653f1b8e71803cbdb2c9c9cb31fe8475e66ecc7be4ecde1a3662cbb14015");
  expect(canonicalJson(JSON.parse(line)) + "\n").toBe(line);
  const log = readApprovalLog(path.join(bundleDir, "snapshots/v001"));
  expect(log.chainOk).toBe(true);
  expect(log.entries[0].status).toBe("approved");
});

test("canonical matches python", () => {
  const v = { reviewer: 'Zoë Łukasz "QA"\u0001\u007f😀\n', b: [1, true, null, 2.5], a: { z: "x", y: "" } };
  expect(canonicalJson(v)).toBe(py("import json,sys;print(json.dumps(json.loads(sys.stdin.read()),sort_keys=True,separators=(',',':')),end='')", JSON.stringify(v)));
});

test("append to v002 with blank \\r\\n head chains from empty and verifies in python", () => {
  const dir = tmpCopy("v002");
  expect(readApprovalLog(dir).head).toBe("");
  const log = appendApproval(dir, ctx, { status: "approved", reviewer: "Zoë QA", comment: "ok" }, new Date("2026-11-24T10:00:00.123Z"));
  expect(log.entries.length).toBe(1);
  expect(log.entries[0].prev_entry_sha256).toBe("");
  expect(log.entries[0].at).toBe("2026-11-24T10:00:00.123000Z");
  expect(log.entries[0].manifest_sha256).toBe(ctx.manifestSha256);
  expect(log.entries[0].synthetic).toBe(true);
  expect(fs.readFileSync(path.join(dir, "approvals.head"), "utf8")).toBe(log.lineHashes[0] + "\n");
  expect(log.chainOk).toBe(true);
  expect(execFileSync("python3", ["tools/verify_approvals.py", dir]).toString()).toMatch(/^OK 1 entries/);
});

test("append refuses already-decided, broken, read-only and anonymous", () => {
  expect(() => appendApproval(tmpCopy("v001"), ctx, dec)).toThrow(/already approved/);
  const broken = tmpCopy("v001");
  fs.writeFileSync(path.join(broken, "approvals.head"), "0".repeat(64) + "\n");
  expect(readApprovalLog(broken).chainOk).toBe(false);
  expect(() => appendApproval(broken, ctx, dec)).toThrow(/chain broken/);
  const ro = tmpCopy("v002");
  fs.chmodSync(ro, 0o555);
  try { expect(() => appendApproval(ro, ctx, dec)).toThrow(/not writable/); } finally { fs.chmodSync(ro, 0o755); }
  expect(() => appendApproval(tmpCopy("v002"), ctx, { ...dec, reviewer: "  " })).toThrow(/reviewer required/);
});

test("verify_approvals.py accepts the untouched bundle and rejects tampering", () => {
  expect(execFileSync("python3", ["tools/verify_approvals.py", path.join(bundleDir, "snapshots/v001")]).toString()).toMatch(/^OK 1 entries head=f6b7653f/);
  const broken = tmpCopy("v001");
  fs.writeFileSync(path.join(broken, "approvals.head"), "0".repeat(64) + "\n");
  expect(() => execFileSync("python3", ["tools/verify_approvals.py", broken], { stdio: "pipe" })).toThrow();
});

test("entries with a blank head, or a non-canonical line, are not a verified chain (matches verify_approvals.py)", () => {
  const noHead = tmpCopy("v001");
  fs.writeFileSync(path.join(noHead, "approvals.head"), "\n");
  expect(readApprovalLog(noHead).chainOk).toBe(false);
  const nonCanon = tmpCopy("v001");
  const line = fs.readFileSync(path.join(nonCanon, "approvals.jsonl"), "utf8");
  const spaced = JSON.stringify(JSON.parse(line), null, 0).replace('"at":', '"at": ') + "\n";
  fs.writeFileSync(path.join(nonCanon, "approvals.jsonl"), spaced);
  fs.writeFileSync(path.join(nonCanon, "approvals.head"), sha256Hex(spaced) + "\n");
  expect(readApprovalLog(nonCanon).chainOk).toBe(false);
});
