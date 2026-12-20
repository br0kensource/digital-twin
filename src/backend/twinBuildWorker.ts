/*
 * Child process that turns a survey data folder into .bim snapshots: TypeScript prep, then the iModel builder.
 * Forked by dataFolder.ts (Electron runs it as plain Node via ELECTRON_RUN_AS_NODE) so the window stays responsive.
 * Receives one BuildJob message and reports BuildMessage events back over the IPC channel.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { IModelHost } from "@itwin/core-backend";
import { buildAllBims } from "./imodel/build";
import { prepBundle } from "./prep/prepBundle";

export interface BuildJob {
  bundleDir: string;
  /** Scratch folder for prep output (deleted afterwards). */
  prepDir: string;
  /** Where B12_v*.bim are written. */
  imodelsDir: string;
  schemaPath: string;
  cacheDir: string;
  name: string;
}

export type BuildMessage =
  | { type: "progress"; done: number; total: number; message: string }
  | { type: "done"; snapshots: number }
  | { type: "error"; message: string };

const send = (m: BuildMessage) => process.send?.(m);

export async function runBuild(job: BuildJob, report: (m: BuildMessage) => void): Promise<number> {
  // prep steps (snapshots + aggregates) and .bim builds are about equal work: weight them the same
  let prepTotal = 1;
  fs.rmSync(job.prepDir, { recursive: true, force: true });
  try {
    prepBundle(job.bundleDir, job.prepDir, {
      name: job.name,
      onProgress: (p) => {
        prepTotal = Math.max(1, p.total);
        report({ type: "progress", done: p.done, total: 2 * prepTotal, message: p.message });
      },
    });
    await IModelHost.startup({ cacheDir: job.cacheDir });
    try {
      let built = 0;
      await buildAllBims(job.prepDir, job.imodelsDir, job.schemaPath, (tag, _file, _counts, i, total) => {
        built = total;
        report({ type: "progress", done: prepTotal + Math.round(((i + 1) / total) * prepTotal), total: 2 * prepTotal, message: `Built ${tag.endsWith("_agg") ? `aggregate through ${tag.slice(0, -4)}` : `snapshot ${tag}`}` });
      });
      return fs.readdirSync(job.imodelsDir).filter((f) => /^B12_v\d+\.bim$/.test(f)).length || built;
    } finally {
      await IModelHost.shutdown();
    }
  } finally {
    fs.rmSync(job.prepDir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  process.once("message", (job: BuildJob) => {
    runBuild(job, send)
      .then((snapshots) => send({ type: "done", snapshots }))
      .catch((e: unknown) => send({ type: "error", message: e instanceof Error ? e.message : String(e) }))
      .finally(() => process.disconnect?.());   // pending messages are flushed first; then the process exits
  });
}

export const workerScript = path.join(__dirname, "twinBuildWorker.js");
