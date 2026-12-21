import { scanSnapshots } from "../src/backend/snapshots";
import { bundleDir } from "./fixtures";

test("scanSnapshots reads status from the bundle", () => {
  const s = scanSnapshots("imodels", bundleDir);
  expect(s.map((x) => [x.tag, x.version, x.status])).toEqual([["v001", 1, "approved"], ["v002", 2, "pending_review"]]);
  expect(s.every((x) => x.bimPath.endsWith(`B12_${x.tag}.bim`) && x.approvalsWritable)).toBe(true);
});

test("scanSnapshots without bundle still lists bims", () => {
  const s = scanSnapshots("imodels", "/nonexistent/bundle");
  expect(s.map((x) => x.status)).toEqual(["unknown", "unknown"]);
  expect(s.every((x) => !x.approvalsWritable && !!x.reason)).toBe(true);
});

test("a forged/unchained 'approved' line does not make the snapshot approved", () => {
  const fs = require("node:fs") as typeof import("node:fs"), os = require("node:os") as typeof import("node:os"), path = require("node:path") as typeof import("node:path");
  const b = fs.mkdtempSync(path.join(os.tmpdir(), "b12-forged-"));
  for (const tag of ["v001", "v002"]) {
    fs.mkdirSync(path.join(b, "snapshots", tag), { recursive: true });
    for (const f of ["metadata.json", "approvals.jsonl", "approvals.head"]) fs.copyFileSync(path.join(bundleDir, "snapshots", tag, f), path.join(b, "snapshots", tag, f));
  }
  fs.writeFileSync(path.join(b, "snapshots/v002/approvals.jsonl"), '{"status":"approved","prev_entry_sha256":"bogus","reviewer":"x"}\n');
  const s = scanSnapshots("imodels", b).find((x) => x.tag === "v002")!;
  expect(s.status).toBe("unknown");
  expect(s.reason).toMatch(/chain/);
});
