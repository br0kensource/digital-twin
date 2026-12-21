/*
 * Survey data folders opened from the app (File → Open data folder…).
 *
 * Opening a folder prepares and builds its .bim snapshots in a child process (twinBuildWorker) into
 *   <root>/<folder name>-<path hash>/build-<time>/B12_v*.bim
 * where <root> is the app's user-data "twins" folder. A stamp records a fingerprint of the data (dataset.json,
 * each snapshot's metadata and approval log, document index, diffs), so reopening an unchanged folder is
 * instant, and a folder whose approvals changed is rebuilt (aggregates leave out rejected surveys).
 * The data folder itself is only read, except that approvals made in the app are appended beside its
 * snapshots, as before. The last opened folder is reopened on the next start.
 *
 * B12_BUNDLE_DIR / B12_IMODELS_DIR (tools/run-twin.sh, tests) take precedence over all of this.
 * No Electron imports: dialogs and event delivery are passed in, so this can be tested under plain Node.
 */
import { type ChildProcess, fork } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { DataFolderState } from "../common/TwinIpc";
import { bundleProblems, PREP_FORMAT, snapshotTags } from "./prep/prepBundle";
import type { BuildJob, BuildMessage } from "./twinBuildWorker";

export interface DataFolderOptions {
  /** Folder for builds and the remembered state (e.g. <userData>/twins). */
  root: string;
  workerScript: string;
  schemaPath: string;
  /** Used when nothing was opened and no env override is set. */
  defaults: { bundleDir: string; imodelsDir: string };
  env?: NodeJS.ProcessEnv;
  onChange?: (s: DataFolderState) => void;
  /** Environment for the build child process (Electron needs ELECTRON_RUN_AS_NODE=1). */
  workerEnv?: NodeJS.ProcessEnv;
}

interface Stamp { source: string; name: string; fingerprint: string; build: string; builtAt: string }

const STAMP = "twin.json";
const ACTIVE = "active.json";

/** Content fingerprint of everything the prep reads that can change what the twin shows. */
export function fingerprint(folder: string): string {
  const h = createHash("sha256");
  const add = (f: string) => {
    h.update(`\0${path.relative(folder, f)}\0`);
    if (fs.existsSync(f) && fs.statSync(f).isFile()) h.update(fs.readFileSync(f));
  };
  h.update(PREP_FORMAT);
  add(path.join(folder, "dataset.json"));
  add(path.join(folder, "documents", "index.csv"));
  const diffs = path.join(folder, "diffs");
  if (fs.existsSync(diffs)) for (const d of fs.readdirSync(diffs).sort()) add(path.join(diffs, d, "diff.json"));
  for (const tag of snapshotTags(folder)) {
    for (const f of ["metadata.json", "manifest.json", "approvals.jsonl", "approvals.head"]) add(path.join(folder, "snapshots", tag, f));
  }
  return h.digest("hex");
}

/** Stable per-folder build directory name: readable folder name plus a hash of the absolute path. */
export function folderKey(folder: string): string {
  const slug = path.basename(folder).replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 40) || "data";
  return `${slug}-${createHash("sha1").update(path.resolve(folder)).digest("hex").slice(0, 10)}`;
}

const readJsonOr = <T>(f: string, fallback: T): T => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8")) as T;
  } catch {
    return fallback;
  }
};

export class DataFolderManager {
  private _state: DataFolderState;
  private _imodelsDir: string;
  private _child?: ChildProcess;

  public constructor(private readonly _opts: DataFolderOptions) {
    const env = _opts.env ?? process.env;
    if (env.B12_BUNDLE_DIR || env.B12_IMODELS_DIR) {
      this._state = { source: "env", folder: path.resolve(env.B12_BUNDLE_DIR ?? _opts.defaults.bundleDir), generation: 0 };
      this._imodelsDir = path.resolve(env.B12_IMODELS_DIR ?? _opts.defaults.imodelsDir);
    } else {
      this._state = { source: "default", folder: path.resolve(_opts.defaults.bundleDir), generation: 0 };
      this._imodelsDir = path.resolve(_opts.defaults.imodelsDir);
    }
  }

  public get state(): DataFolderState {
    return this._state;
  }

  public get bundleDir(): string {
    return this._state.folder;
  }

  public get imodelsDir(): string {
    return this._imodelsDir;
  }

  public get busy(): boolean {
    return !!this._state.building;
  }

  private setState(patch: Partial<DataFolderState>): void {
    this._state = { ...this._state, ...patch };
    for (const k of Object.keys(patch) as (keyof DataFolderState)[]) if (patch[k] === undefined) delete this._state[k];
    this._opts.onChange?.(this._state);
  }

  /** At startup: delete builds no stamp refers to, then reopen the last folder (rebuilding if its data changed). */
  public async restore(): Promise<void> {
    this.removeStaleBuilds();
    if (this._state.source === "env") return;
    const last = readJsonOr<{ folder?: string }>(path.join(this._opts.root, ACTIVE), {}).folder;
    if (last && fs.existsSync(last) && !bundleProblems(last).length) await this.open(last);
  }

  /** Open a survey data folder: reuse a matching build or build it now. Resolves once it is active (or failed). */
  public async open(folderIn: string, opts: { force?: boolean } = {}): Promise<DataFolderState> {
    const folder = path.resolve(folderIn);
    if (this.busy) throw new Error("A data folder is already being built. Wait for it to finish.");
    const problems = fs.existsSync(folder) ? bundleProblems(folder) : ["the folder does not exist"];
    if (problems.length) {
      this.setState({ error: { folder, message: `This is not a survey data folder: ${problems.join(", ")}. Choose the folder that contains dataset.json and snapshots/.` } });
      return this._state;
    }
    const name = path.basename(folder);
    const dir = path.join(this._opts.root, folderKey(folder));
    const stamp = readJsonOr<Stamp | undefined>(path.join(dir, STAMP), undefined);
    const fp = fingerprint(folder);
    if (!opts.force && stamp && stamp.source === folder && stamp.fingerprint === fp && this.hasBims(path.join(dir, stamp.build))) {
      this.activate(folder, name, path.join(dir, stamp.build));
      return this._state;
    }
    const build = `build-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    const job: BuildJob = {
      bundleDir: folder, name, prepDir: path.join(dir, "prep-tmp"), imodelsDir: path.join(dir, build),
      schemaPath: this._opts.schemaPath, cacheDir: path.join(this._opts.root, ".imodelhost-cache"),
    };
    this.setState({ building: { folder, done: 0, total: 1, message: "Starting" }, error: undefined });
    try {
      fs.mkdirSync(dir, { recursive: true });
      await this.runWorker(job);
      if (!this.hasBims(job.imodelsDir)) throw new Error("the build finished without any snapshots");
      fs.writeFileSync(path.join(dir, STAMP), JSON.stringify({ source: folder, name, fingerprint: fp, build, builtAt: new Date().toISOString() } satisfies Stamp, null, 2));
      this.activate(folder, name, job.imodelsDir);
    } catch (e) {
      fs.rmSync(job.imodelsDir, { recursive: true, force: true });
      this.setState({ building: undefined, error: { folder, message: e instanceof Error ? e.message : String(e) } });
    }
    return this._state;
  }

  public async rebuild(): Promise<DataFolderState> {
    return this.open(this._state.folder, { force: true });
  }

  public dismissError(): DataFolderState {
    this.setState({ error: undefined });
    return this._state;
  }

  /** Stop a running build (app quit). */
  public dispose(): void {
    this._child?.kill();
  }

  private hasBims(dir: string): boolean {
    return fs.existsSync(dir) && fs.readdirSync(dir).some((f) => /^B12_v\d+\.bim$/.test(f));
  }

  private activate(folder: string, name: string, imodelsDir: string): void {
    this._imodelsDir = imodelsDir;
    fs.mkdirSync(this._opts.root, { recursive: true });
    fs.writeFileSync(path.join(this._opts.root, ACTIVE), JSON.stringify({ folder }, null, 2));
    this.setState({ source: "opened", folder, name, generation: this._state.generation + 1, building: undefined, error: undefined });
  }

  /** Remove build-* folders that no stamp points to (left by rebuilds; on Windows they may have been open). */
  private removeStaleBuilds(): void {
    if (!fs.existsSync(this._opts.root)) return;
    for (const key of fs.readdirSync(this._opts.root)) {
      const dir = path.join(this._opts.root, key);
      if (!fs.statSync(dir).isDirectory() || key.startsWith(".")) continue;
      const keep = readJsonOr<Stamp | undefined>(path.join(dir, STAMP), undefined)?.build;
      for (const d of fs.readdirSync(dir)) {
        if ((d.startsWith("build-") && d !== keep) || d === "prep-tmp") {
          try {
            fs.rmSync(path.join(dir, d), { recursive: true, force: true });
          } catch {
            // still in use: try again next start
          }
        }
      }
    }
  }

  private async runWorker(job: BuildJob): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = fork(this._opts.workerScript, [], {
        env: { ...process.env, ...this._opts.workerEnv },
        stdio: ["ignore", "inherit", "inherit", "ipc"],
      });
      this._child = child;
      let settled = false;
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        this._child = undefined;
        if (err) reject(err);
        else resolve();
      };
      child.on("message", (m: BuildMessage) => {
        if (m.type === "progress") this.setState({ building: { folder: job.bundleDir, done: m.done, total: m.total, message: m.message } });
        else if (m.type === "done") finish();
        else if (m.type === "error") finish(new Error(m.message));
      });
      child.on("error", (e) => finish(e));
      child.on("close", (code, signal) => finish(new Error(`the build process stopped (${signal ?? `exit code ${code}`})`)));
      child.send(job);
    });
  }
}
