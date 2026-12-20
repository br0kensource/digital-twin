import type { PrepDiff, PrepMeta, PrepRoom } from "../../../common/prepTypes";

export interface DiffSummary {
  changes: { operation: string; target: string | null; assetId: string | null; roomId: string | null; date: string; reliability: string; factor?: number; recordId: string }[];
  removed: number;
  added: number;
  moved: number;
  voxels: { disappeared: number; appeared: number; unknown: number };
  newlySeen: number;
  newlyBlind: number;
  significant: number;
  compared: number;
  byRoom: { room: string; roomId: string | null; significant: number; cells: number }[];
}

export function diffSummary(diff: PrepDiff | null, rooms: PrepRoom[]): DiffSummary | null {
  if (!diff) return null;
  const code = (id: string) => rooms.find((r) => r.room_id === id)?.code ?? id.slice(0, 8);
  return {
    changes: diff.changes_applied.map((c) => ({
      operation: c.operation, target: c.target, assetId: c.asset_id, roomId: c.room_id, date: c.date, reliability: c.reliability,
      recordId: c.record_id, ...(typeof c.params?.factor === "number" ? { factor: c.params.factor } : {}),
    })),
    removed: diff.assets.removed.length,
    added: diff.assets.added.length,
    moved: diff.assets.moved.length,
    voxels: diff.geometry,
    newlySeen: diff.coverage.newly_seen,
    newlyBlind: diff.coverage.newly_blind,
    significant: diff.dose.significant,
    compared: diff.dose.cells_compared,
    byRoom: Object.entries(diff.dose.rooms)
      .filter(([, v]) => v.significant > 0)
      .map(([id, v]) => ({ room: id ? code(id) : "outside rooms", roomId: id || null, significant: v.significant, cells: v.cells })),
  };
}

export interface CalibrationRow { id: string; kind: string; certificate?: string; date?: string; due?: string; inDate: boolean | null }

/** In date when the calibration is due on/after the survey start date; null when the instrument has no calibration. */
export function calibrationRows(meta: PrepMeta): CalibrationRow[] {
  const start = meta.metadata.measured_start.slice(0, 10);
  return meta.metadata.instruments.map((i) => ({
    id: i.id, kind: i.kind, certificate: i.calibration?.certificate, date: i.calibration?.date, due: i.calibration?.due,
    inDate: i.calibration ? i.calibration.due >= start : null,
  }));
}

export const REVIEW_CHECKS = [
  "Coverage adequate for intended decisions (see Unknowns)",
  "Changes since parent reconciled with records / permits",
  "Instruments in calibration",
  "Dose anomalies reviewed and explained",
] as const;

export function canApprove(f: { reviewer: string; checks: boolean[] }): boolean {
  return f.reviewer.trim().length > 0 && f.checks.length === REVIEW_CHECKS.length && f.checks.every(Boolean);
}
