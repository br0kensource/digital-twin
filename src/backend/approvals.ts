/*
 * Approval log beside each snapshot: bundle/snapshots/<v>/approvals.jsonl + approvals.head.
 * Byte-compatible with the bundle: line = json.dumps(entry, sort_keys=True, separators=(",", ":")) + "\n",
 * prev_entry_sha256 = sha256(previous line incl. "\n") ("" for the first), head = sha256(last line) + "\n".
 * Never written into a .bim (snapshots are immutable).
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { ApprovalDecision, ApprovalEntry, ApprovalLog } from "../common/TwinIpc";

/** Python json.dumps(v, sort_keys=True, separators=(",", ":")) with ensure_ascii=True. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") {
    return JSON.stringify(v).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  }
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${canonicalJson(k)}:${canonicalJson(o[k])}`).join(",")}}`;
}

export function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

/** Read bundle/snapshots/<v>/approvals.jsonl (+ .head). Lines keep their trailing "\n". */
export function readApprovalEntries(snapshotDir: string): { lines: string[]; entries: ApprovalEntry[]; head: string } {
  const logFile = path.join(snapshotDir, "approvals.jsonl");
  const headFile = path.join(snapshotDir, "approvals.head");
  const text = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
  const lines = text.split(/(?<=\n)/).filter((l) => l.trim().length > 0);
  const entries = lines.map((l) => JSON.parse(l) as ApprovalEntry);
  const head = fs.existsSync(headFile) ? fs.readFileSync(headFile, "utf8").trim() : "";
  return { lines, entries, head };
}

function isWritable(dir: string): string | undefined {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return undefined;
  } catch (e) {
    return fs.existsSync(dir) ? `${dir} is read-only` : `${dir} does not exist`;
  }
}

export function readApprovalLog(snapshotDir: string): ApprovalLog {
  const { lines, entries, head } = readApprovalEntries(snapshotDir);
  const lineHashes = lines.map(sha256Hex);
  // Same rules as tools/verify_approvals.py: canonical lines, prev hashes chain, head == last line hash.
  let chainOk = entries.every((e, i) => e.prev_entry_sha256 === (i ? lineHashes[i - 1] : ""))
    && lines.every((l, i) => `${canonicalJson(entries[i])}\n` === l);
  if (head !== (lineHashes[lineHashes.length - 1] ?? "")) chainOk = false;
  const reason = isWritable(snapshotDir);
  return { entries, lineHashes, head, chainOk, writable: !reason, ...(reason ? { error: `approvals not writable: ${reason}` } : {}) };
}

/** `YYYY-MM-DDTHH:MM:SS.ffffffZ` like the bundle's Python timestamps. */
export function approvalTimestamp(d: Date): string {
  return d.toISOString().replace(/\.(\d{3})Z$/, ".$1000Z");
}

/** Append one decision. Re-reads the files from disk; refuses broken, decided, read-only or anonymous appends. */
export function appendApproval(
  snapshotDir: string, ctx: { manifestSha256: string; syntheticNotice: string }, d: ApprovalDecision, now = new Date(),
): ApprovalLog {
  const reviewer = d.reviewer.trim();
  if (!reviewer) throw new Error("reviewer required");
  if (d.status !== "approved" && d.status !== "rejected") throw new Error(`invalid status ${String(d.status)}`);
  const unwritable = isWritable(snapshotDir);
  if (unwritable) throw new Error(`approvals not writable: ${unwritable}`);
  const log = readApprovalLog(snapshotDir);
  if (!log.chainOk) throw new Error("approval chain broken — refusing to append; inspect approvals.jsonl/approvals.head");
  const last = log.entries[log.entries.length - 1];
  if (last) throw new Error(`snapshot already ${last.status} by ${last.reviewer} at ${last.at}`);
  const entry: ApprovalEntry = {
    at: approvalTimestamp(now),
    comment: d.comment.trim(),
    manifest_sha256: ctx.manifestSha256,
    prev_entry_sha256: log.lineHashes[log.lineHashes.length - 1] ?? "",
    reviewer,
    status: d.status,
    synthetic: true,
    synthetic_notice: ctx.syntheticNotice,
  };
  const line = `${canonicalJson(entry)}\n`;
  fs.appendFileSync(path.join(snapshotDir, "approvals.jsonl"), line, "utf8");
  const headTmp = path.join(snapshotDir, `.approvals.head.${process.pid}.tmp`);
  fs.writeFileSync(headTmp, `${sha256Hex(line)}\n`, "utf8");
  fs.renameSync(headTmp, path.join(snapshotDir, "approvals.head"));
  return readApprovalLog(snapshotDir);
}
