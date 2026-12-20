import * as fs from "node:fs";
import * as path from "node:path";
import { IModelDb, IpcHandler, IpcHost } from "@itwin/core-backend";
import { dialog } from "electron";
import { TWIN_BLOB_NS, TWIN_NS, type TwinJsonName } from "../common/prepTypes";
import {
  type ApprovalDecision, type ApprovalLog, type DataFolderState, type SnapshotInfo, twinChannel, twinEventChannel, type TwinIpc, type TwinView,
} from "../common/TwinIpc";
import { appendApproval, readApprovalLog } from "./approvals";
import { DataFolderManager } from "./dataFolder";
import { scanSnapshots } from "./snapshots";
import { workerScript } from "./twinBuildWorker";

const appRoot = path.join(__dirname, "..", "..");

/** Which data the twin shows: env overrides, else the opened data folder, else ../examples/example_1 + ./imodels. */
export let dataFolders: DataFolderManager | undefined;

/** Create the data-folder manager (after app ready: needs the user-data path). Call restore() on it to reopen the last folder. */
export function startDataFolders(userDataDir: string): DataFolderManager {
  dataFolders = new DataFolderManager({
    root: path.join(userDataDir, "twins"),
    workerScript,
    workerEnv: { ELECTRON_RUN_AS_NODE: "1" },
    schemaPath: path.join(appRoot, "schemas", "DecomTwin.ecschema.xml"),
    defaults: { bundleDir: path.join(appRoot, "..", "examples", "example_1"), imodelsDir: path.join(appRoot, "imodels") },
    onChange: (s) => {
      try {
        IpcHost.send(twinEventChannel, s);
      } catch {
        // no window yet: the frontend asks for the state when it starts
      }
    },
  });
  return dataFolders;
}

export const twinPaths = {
  bundleDir: () => dataFolders?.bundleDir ?? path.resolve(process.env.B12_BUNDLE_DIR ?? path.join(appRoot, "..", "examples", "example_1")),
  imodelsDir: () => dataFolders?.imodelsDir ?? path.resolve(process.env.B12_IMODELS_DIR ?? path.join(appRoot, "imodels")),
};

/** Native folder picker, then open (build) the chosen folder. Used by File → Open data folder… and the empty state. */
export async function chooseDataFolder(): Promise<DataFolderState> {
  if (!dataFolders) throw new Error("data folders not started");
  if (dataFolders.busy) return dataFolders.state;
  const r = await dialog.showOpenDialog({
    title: "Open survey data folder",
    buttonLabel: "Open data folder",
    message: "Choose the folder that contains dataset.json and snapshots/",
    properties: ["openDirectory"],
    defaultPath: dataFolders.state.folder,
  });
  if (r.canceled || !r.filePaths[0]) return dataFolders.state;
  return dataFolders.open(r.filePaths[0]);
}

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

  public async getDataFolderState(): Promise<DataFolderState> {
    if (!dataFolders) throw new Error("data folders not started");
    return dataFolders.state;
  }

  public async openDataFolder(): Promise<DataFolderState> {
    return chooseDataFolder();
  }

  public async rebuildDataFolder(): Promise<DataFolderState> {
    if (!dataFolders) throw new Error("data folders not started");
    if (dataFolders.busy) return dataFolders.state;
    return dataFolders.rebuild();
  }

  public async dismissDataFolderError(): Promise<DataFolderState> {
    if (!dataFolders) throw new Error("data folders not started");
    return dataFolders.dismissError();
  }
}
