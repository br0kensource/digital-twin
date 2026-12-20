import * as fs from "node:fs";
import * as path from "node:path";
import type { ApprovalStatus, SnapshotInfo } from "../common/TwinIpc";
import { readApprovalLog } from "./approvals";

/** Approved only when the log's hash chain is intact; a broken/forged log never unlocks planning use. */
function statusOf(snapshotDir: string): { status: ApprovalStatus; reason?: string } {
  try {
    const log = readApprovalLog(snapshotDir);
    if (!log.chainOk) return { status: "unknown", reason: "approval hash chain broken — inspect approvals.jsonl / approvals.head" };
    const last = log.entries[log.entries.length - 1];
    if (last) return { status: last.status };
    const meta = JSON.parse(fs.readFileSync(path.join(snapshotDir, "metadata.json"), "utf8"));
    const s = meta?.approval?.status;
    return { status: s === "rejected" || s === "pending_review" ? s : "unknown" };
  } catch (e) {
    return { status: "unknown", reason: `approval log unreadable: ${(e as Error).message}` };
  }
}

/** List imodels/B12_v*.bim with their approval status read from the (live) bundle, and the matching B12_v*_agg.bim if built. */
export function scanSnapshots(imodelsDir: string, bundleDir: string): SnapshotInfo[] {
  if (!fs.existsSync(imodelsDir)) return [];
  return fs.readdirSync(imodelsDir)
    .map((f) => /^B12_(v(\d+))\.bim$/.exec(f))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => {
      const tag = m[1];
      const snapDir = path.join(bundleDir, "snapshots", tag);
      let approvalsWritable = false;
      let reason: string | undefined;
      if (!fs.existsSync(snapDir)) {
        reason = `bundle snapshot folder not found: ${snapDir}`;
      } else {
        try {
          fs.accessSync(snapDir, fs.constants.W_OK);
          approvalsWritable = true;
        } catch {
          reason = `bundle snapshot folder is read-only: ${snapDir}`;
        }
      }
      const st = fs.existsSync(snapDir) ? statusOf(snapDir) : { status: "unknown" as const };
      if (st.reason) { reason = st.reason; approvalsWritable = false; }
      const agg = path.resolve(imodelsDir, `B12_${tag}_agg.bim`);
      return {
        tag,
        version: Number(m[2]),
        bimPath: path.resolve(imodelsDir, m[0]),
        ...(fs.existsSync(agg) ? { aggregateBimPath: agg } : {}),
        status: st.status,
        approvalsWritable,
        ...(reason ? { reason } : {}),
      } satisfies SnapshotInfo;
    })
    .sort((a, b) => a.version - b.version);
}
