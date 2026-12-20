/* Snapshot vs aggregate view: which .bim to open and what approval status the view really has. Pure (unit tested). */
import type { AggregateInfo, CoverageSummary, PrepDiff, PrepMeta } from "../../../common/prepTypes";
import type { ApprovalStatus, SnapshotInfo, TwinView } from "../../../common/TwinIpc";

/** The view actually shown: an aggregate needs a built B12_<tag>_agg.bim (none exists for the first snapshot). */
export function effectiveView(current: SnapshotInfo | undefined, view: TwinView): TwinView {
  return view === "aggregate" && current?.aggregateBimPath ? "aggregate" : "snapshot";
}

export function activeBimPath(current: SnapshotInfo, view: TwinView): string {
  return (view === "aggregate" && current.aggregateBimPath) || current.bimPath;
}

export interface ViewStatus {
  status: ApprovalStatus;
  /** Aggregate only: surveys it draws on, grouped by their live approval status. */
  aggregate?: { through: string; surveys: string[]; pending: string[]; rejected: string[]; unknown: string[] };
}

/** Surveys that still contribute something to the aggregate (the latest one always counts). */
export function contributingTags(info: AggregateInfo): string[] {
  return info.sources
    .filter((s) => s.tag === info.through || s.readings + s.points + s.dose_cells + (s.swabs ?? 0) + (s.air ?? 0) + (s.photos ?? 0) > 0)
    .map((s) => s.tag);
}

/**
 * Status of what is on screen. A snapshot has its own status. An aggregate is approved only when every survey it
 * draws on is approved now; a survey rejected after the aggregate was built makes it "unknown" until it is rebuilt.
 * Before the aggregate's data has loaded, every snapshot up to the current one is assumed to contribute.
 */
export function viewStatus(current: SnapshotInfo, view: TwinView, snapshots: SnapshotInfo[], meta?: Pick<PrepMeta, "aggregate">): ViewStatus {
  if (effectiveView(current, view) !== "aggregate") return { status: current.status };
  const tags = meta?.aggregate ? contributingTags(meta.aggregate) : snapshots.filter((s) => s.version <= current.version).map((s) => s.tag);
  const statusOf = (t: string) => snapshots.find((s) => s.tag === t)?.status ?? "unknown";
  const pick = (st: ApprovalStatus) => tags.filter((t) => statusOf(t) === st);
  const pending = pick("pending_review"), rejected = pick("rejected"), unknown = pick("unknown");
  const status: ApprovalStatus = rejected.length || unknown.length ? "unknown" : pending.length ? "pending_review" : "approved";
  return { status, aggregate: { through: current.tag, surveys: tags, pending, rejected, unknown } };
}

/** Coverage headline: per-survey surface coverage, or (aggregate) floor seen by any survey. */
export function coverageLine(cs: CoverageSummary): string {
  const seen = cs.surface_seen_pct != null ? `Surface seen ${cs.surface_seen_pct.toFixed(1)}%` : `Floor seen by any survey ${(cs.floor_seen_pct ?? 0).toFixed(1)}%`;
  return `${seen} · blind spots ${cs.blind_spot_area_m2.toFixed(2)} m²`;
}

/** "v002, v003, v004 +9 more" */
export function tagList(tags: string[], max = 4): string {
  return tags.length <= max ? tags.join(", ") : `${tags.slice(0, max).join(", ")} +${tags.length - max} more`;
}

export interface ChangesSummary {
  /** One-line explanation for the layer toggle. */
  text: string;
  up: number;
  down: number;
  compared: number;
  voxels: number;
  removed: number;
  newRooms: string[];
}

/** What the "Changes vs previous snapshot" layer can show for this snapshot, in words. */
export function changesSummary(meta: Pick<PrepMeta, "parent_snapshot_id" | "tag">, diff: PrepDiff | null, roomCode: (id: string) => string): ChangesSummary {
  const none = { up: 0, down: 0, compared: 0, voxels: 0, removed: 0, newRooms: [] };
  if (!diff) {
    return { ...none, text: meta.parent_snapshot_id ? `No diff was supplied for ${meta.tag} in the data.` : `${meta.tag} is the first snapshot: nothing to compare with.` };
  }
  const sig = diff.cells.filter((c) => c.sig);
  const up = sig.filter((c) => c.delta > 0).length, down = sig.length - up;
  const newRooms = (diff.coverage.only_in_second ?? []).map(roomCode);
  const removed = diff.assets.removed.length, voxels = diff.changed_voxels.length;
  const from = `v${String(diff.from_version).padStart(3, "0")}`, to = `v${String(diff.to_version).padStart(3, "0")}`;
  const parts = [
    diff.cells.length
      ? sig.length ? `${sig.length} of ${diff.cells.length} dose cells measured in both changed significantly (${up} up, ${down} down)` : `no significant dose change in the ${diff.cells.length} cells measured in both`
      : "no area was dose-surveyed in both, so dose could not be compared",
    voxels ? `${voxels} LiDAR voxels changed` : "no geometry change detected",
  ];
  if (removed) parts.push(`${removed} asset${removed > 1 ? "s" : ""} removed`);
  if (newRooms.length) parts.push(`surveyed now but not in ${from}: ${tagList(newRooms, 3)}`);
  return { text: `${from} → ${to}: ${parts.join("; ")}.`, up, down, compared: diff.cells.length, voxels, removed, newRooms };
}
