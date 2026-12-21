/* eslint-disable @typescript-eslint/naming-convention -- field names are the prep JSON format (snake_case, shared with prep_bundle.py) */
/*
 * prepBundle: turn a synth-facility survey bundle into per-snapshot prep folders for the twin.
 * TypeScript port of prep/prep_bundle.py (which stays as the reference implementation; tests/prep.test.ts
 * checks the two agree). Runs inside the app, so a data folder can be opened without Python.
 *
 * Writes <out>/<tag>/ for every snapshot (tag = v001, v002, ...):
 *   meta.json rooms.json assets.json readings.json swabs.json air.json photos.json records.json legacy_ids.json
 *   documents.json coverage.json plan_grid.json trajectory.json diff.json points.bin photos/ approvals.jsonl
 * and, unless aggregate is false, <out>/<tag>_agg/ for every snapshot after the first.
 *
 * Data honesty: the point-cloud reader keeps only geometry and segmentation columns. Every dose value is derived
 * from the robot's measured dose_readings.csv (inverse-distance weighting in log space).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { aggregateJobs, buildAggregate } from "./aggregate";
import { type CsvRow, readCsv, readJson } from "./io";
import { buildDiffs, buildDocuments } from "./layers";
import { buildSnapshot, type SnapshotState } from "./snapshot";

/** Bump when prep or builder output changes, so cached builds of opened data folders are rebuilt. */
export const PREP_FORMAT = "ts-1";

export interface PrepProgress {
  /** Steps finished so far and the total (snapshots + aggregates). */
  done: number;
  total: number;
  message: string;
}

export interface PrepOptions {
  /** Facility display name (default: the bundle folder name). */
  name?: string;
  aggregate?: boolean;
  log?: (msg: string) => void;
  onProgress?: (p: PrepProgress) => void;
}

/** Missing pieces that stop a folder from being used as a survey bundle (empty = looks fine). */
export function bundleProblems(bundle: string): string[] {
  const problems: string[] = [];
  if (!fs.existsSync(path.join(bundle, "dataset.json"))) problems.push("dataset.json is missing");
  const snaps = path.join(bundle, "snapshots");
  if (!fs.existsSync(snaps) || !fs.statSync(snaps).isDirectory()) problems.push("the snapshots/ folder is missing");
  else if (!snapshotTags(bundle).length) problems.push("snapshots/ has no survey folders");
  return problems;
}

export function snapshotTags(bundle: string): string[] {
  const dir = path.join(bundle, "snapshots");
  return fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory()).sort();
}

export function prepBundle(bundleIn: string, outIn: string, opts: PrepOptions = {}): string[] {
  const bundle = path.resolve(bundleIn), out = path.resolve(outIn);
  const log = opts.log ?? (() => undefined);
  fs.mkdirSync(out, { recursive: true });
  const ds = readJson(path.join(bundle, "dataset.json"));
  const documents = buildDocuments(bundle);
  const diffs = buildDiffs(bundle);
  const ddFile = path.join(bundle, "dictionary", "dd_mapping.csv");
  const ddMap = new Map<string, CsvRow>(fs.existsSync(ddFile) ? readCsv(ddFile).map((r) => [r.object_id ?? "", r]) : []);
  const tags = snapshotTags(bundle);
  const total = tags.length + (opts.aggregate === false ? 0 : Math.max(0, tags.length - 1));
  let done = 0;
  const step = (message: string) => { log(message); opts.onProgress?.({ done, total, message }); };

  const states: SnapshotState[] = [];
  for (const vdir of tags) {
    step(`Preparing survey ${vdir}`);
    const target = path.join(out, vdir);
    fs.rmSync(target, { recursive: true, force: true });
    states.push(buildSnapshot(bundle, vdir, target, ds, documents, diffs, ddMap, opts.name, log));
    done++;
  }
  for (const [i, use, excluded] of opts.aggregate === false ? [] : aggregateJobs(states)) {
    const tag = states[i].tag;
    step(`Combining surveys up to ${tag}`);
    const aggDir = path.join(out, `${tag}_agg`);
    fs.rmSync(aggDir, { recursive: true, force: true });
    if (use === null) log(`${tag}_agg: skipped, ${tag} was rejected at review`);
    else buildAggregate(use, aggDir, excluded, log);
    done++;
  }
  opts.onProgress?.({ done, total, message: "Prepared" });
  return tags;
}
