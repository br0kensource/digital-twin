import * as fs from "node:fs";
import * as path from "node:path";
import { IModelDb, IpcHandler } from "@itwin/core-backend";
import { TWIN_BLOB_NS, TWIN_NS, type TwinJsonName } from "../common/prepTypes";
import { type ApprovalDecision, type ApprovalLog, type SnapshotInfo, twinChannel, type TwinIpc, type TwinView } from "../common/TwinIpc";
import { appendApproval, readApprovalLog } from "./approvals";
import { scanSnapshots } from "./snapshots";

const appRoot = path.join(__dirname, "..", "..");
export const twinPaths = {
  bundleDir: () => path.resolve(process.env.B12_BUNDLE_DIR ?? path.join(appRoot, "..", "examples", "example_1")),
  imodelsDir: () => path.resolve(process.env.B12_IMODELS_DIR ?? path.join(appRoot, "imodels")),
};

/** IPC for the twin frontend: snapshot list, data stored in the open .bim, and the approval log beside the bundle. */
export default class TwinHandler extends IpcHandler implements TwinIpc {
  public get channelName() {
    return twinChannel;
  }

  public async listSnapshots(): Promise<SnapshotInfo[]> {
    return scanSnapshots(twinPaths.imodelsDir(), twinPaths.bundleDir());
  }

  public async initialTag(): Promise<string | undefined> {
    return process.env.B12_SNAPSHOT || undefined;
  }

  public async initialView(): Promise<TwinView | undefined> {
    return process.env.B12_VIEW === "aggregate" ? "aggregate" : undefined;
  }

  public async getTwinJson(iModelKey: string, name: TwinJsonName): Promise<string | undefined> {
    return IModelDb.findByKey(iModelKey).queryFilePropertyString({ namespace: TWIN_NS, name });
  }

  public async getTwinBlob(iModelKey: string, name: string): Promise<Uint8Array | undefined> {
    return IModelDb.findByKey(iModelKey).queryFilePropertyBlob({ namespace: TWIN_BLOB_NS, name });
  }

  private snapshotDir(tag: string): string {
    if (!/^v\d+$/.test(tag)) throw new Error(`invalid snapshot tag ${tag}`);
    return path.join(twinPaths.bundleDir(), "snapshots", tag);
  }

  public async readApprovals(tag: string): Promise<ApprovalLog> {
    const dir = this.snapshotDir(tag);
    if (!fs.existsSync(dir)) return { entries: [], lineHashes: [], head: "", chainOk: false, writable: false, error: `bundle snapshot folder not found: ${dir}` };
    return readApprovalLog(dir);
  }

  /** Append a review decision beside the snapshot (never into the immutable .bim). */
  public async appendApproval(tag: string, decision: ApprovalDecision): Promise<ApprovalLog> {
    const ds = JSON.parse(fs.readFileSync(path.join(twinPaths.bundleDir(), "dataset.json"), "utf8"));
    const version = Number(tag.slice(1));
    const snap = (ds.snapshots as { version: number; manifest_sha256: string }[]).find((x) => x.version === version);
    if (!snap) throw new Error(`snapshot ${tag} not listed in dataset.json`);
    return appendApproval(this.snapshotDir(tag), { manifestSha256: snap.manifest_sha256, syntheticNotice: ds.synthetic_notice }, decision);
  }
}
