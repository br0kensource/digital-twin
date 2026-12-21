import { iTwinChannel } from "@itwin/core-common";
import type { TwinJsonName } from "./prepTypes";

export const twinChannel = iTwinChannel("b12-twin");
/** Backend -> frontend push channel: DataFolderState on every change (open / build progress / done / error). */
export const twinEventChannel = iTwinChannel("b12-twin-events");

/** Which survey data the app shows, and any build of a newly opened data folder. */
export interface DataFolderState {
  /** env: B12_BUNDLE_DIR / B12_IMODELS_DIR; opened: File → Open data folder; default: ../examples/example_1 + ./imodels. */
  source: "env" | "opened" | "default";
  /** The survey data folder in use (approvals are written beside its snapshots). */
  folder: string;
  /** Facility name shown for an opened folder (its folder name). */
  name?: string;
  /** Bumped whenever the active snapshots change, so the frontend knows to reload. */
  generation: number;
  /** Set while a data folder is being prepared and built. */
  building?: { folder: string; done: number; total: number; message: string };
  /** Why the last open/build failed (cleared by the next one). */
  error?: { folder: string; message: string };
}

export type ApprovalStatus = "approved" | "rejected" | "pending_review" | "unknown";

export interface SnapshotInfo {
  tag: string;
  version: number;
  bimPath: string;
  status: ApprovalStatus;
  /** true when bundle/snapshots/<tag>/ exists and is writable (approvals can be appended). */
  approvalsWritable: boolean;
  /** Why approvals cannot be written (missing bundle, read-only...). */
  reason?: string;
  /** B12_<tag>_agg.bim: all surveys up to this one combined (absent for the first snapshot). */
  aggregateBimPath?: string;
}

export type TwinView = "snapshot" | "aggregate";

/** One line of approvals.jsonl, byte-compatible with the bundle (keys sorted when serialised). */
export interface ApprovalEntry {
  at: string;
  comment: string;
  manifest_sha256: string;
  prev_entry_sha256: string;
  reviewer: string;
  status: "approved" | "rejected";
  synthetic: true;
  synthetic_notice: string;
}

export interface ApprovalDecision {
  status: "approved" | "rejected";
  reviewer: string;
  comment: string;
}

export interface ApprovalLog {
  entries: ApprovalEntry[];
  /** SHA-256 hex of each line including its trailing "\n". */
  lineHashes: string[];
  /** Content of approvals.head, trimmed ("" when blank). */
  head: string;
  chainOk: boolean;
  writable: boolean;
  error?: string;
}

export interface TwinIpc {
  listSnapshots(): Promise<SnapshotInfo[]>;
  /** Snapshot to open first (env B12_SNAPSHOT), else undefined = latest. */
  initialTag(): Promise<string | undefined>;
  /** View to open first (env B12_VIEW=aggregate), else undefined = snapshot. */
  initialView(): Promise<TwinView | undefined>;
  getTwinJson(iModelKey: string, name: TwinJsonName): Promise<string | undefined>;
  getTwinBlob(iModelKey: string, name: string): Promise<Uint8Array | undefined>;
  readApprovals(tag: string): Promise<ApprovalLog>;
  appendApproval(tag: string, decision: ApprovalDecision): Promise<ApprovalLog>;
  getDataFolderState(): Promise<DataFolderState>;
  /** Ask for a folder (native dialog) and open it; resolves when the build finishes, fails or is cancelled. */
  openDataFolder(): Promise<DataFolderState>;
  /** Rebuild the current data folder from scratch (e.g. after approvals changed what the aggregates contain). */
  rebuildDataFolder(): Promise<DataFolderState>;
  dismissDataFolderError(): Promise<DataFolderState>;
}
