/* Pure twin state (no iTwin runtime imports) so it can be unit tested. */
import type { IModelConnection } from "@itwin/core-frontend";
import type { TwinJsonMap } from "../../common/prepTypes";
import type { ApprovalLog, DataFolderState, SnapshotInfo, TwinView } from "../../common/TwinIpc";
import { DEFAULT_LAYERS, type LayerKey } from "./lib/layers";
import type { PlanGrid } from "./lib/planGrid";
import type { PointSet } from "./lib/points";
import type { RouteResult } from "./lib/route";

export type TwinKind = "room" | "asset" | "reading" | "swab" | "air" | "photo" | "record" | "document" | "ghost" | "other";

export interface TwinSelection {
  elementId: string;
  kind: TwinKind;
  twinId?: string;
}

export interface TwinIdMap {
  byTwin: Map<string, string>;
  twinOf: Map<string, string>;
  kindOf: Map<string, TwinKind>;
}

/** Data loaded from the open .bim (file properties), plus parsed binary-friendly forms. */
export type TwinData = TwinJsonMap & { planGrid: PlanGrid; points?: PointSet; [k: string]: unknown };

export interface RouteState {
  a?: [number, number];
  b?: [number, number];
  picking: boolean;
  speed: number;
  taskMin: number;
  result?: RouteResult;
  /** Set by the demo button: what the demo route ends beside. */
  demoTarget?: string;
}

export interface TwinState {
  snapshots: SnapshotInfo[];
  current?: SnapshotInfo;
  iModel?: IModelConnection;
  data?: TwinData;
  ids?: TwinIdMap;
  selection?: TwinSelection;
  approvals?: ApprovalLog;
  layers: Record<LayerKey, boolean>;
  colorMode: "dose" | "geometry" | "room";
  cutHeight: number;
  route: RouteState;
  /** Preferred view; falls back to "snapshot" where no aggregate exists (see lib/aggregate effectiveView). */
  view: TwinView;
  /** Which data folder is shown, and any build in progress (File → Open data folder…). */
  dataFolder?: DataFolderState;
}

export function initialTwinState(): TwinState {
  return {
    view: "snapshot",
    snapshots: [],
    layers: { ...DEFAULT_LAYERS },
    colorMode: "dose",
    cutHeight: 2.2,
    route: { picking: false, speed: 0.8, taskMin: 10 },
  };
}

/** New snapshot: drop everything tied to the old iModel, keep the user's view preferences. */
export function resetForSnapshot(s: TwinState, next: SnapshotInfo): TwinState {
  return {
    ...s,
    current: next,
    iModel: undefined,
    data: undefined,
    ids: undefined,
    selection: undefined,
    approvals: undefined,
    route: { picking: false, speed: s.route.speed, taskMin: s.route.taskMin },
  };
}

/** Accept an attach only if it is the latest one and its snapshot (and view) is still current (guards fast switching). */
export function acceptAttach(s: TwinState, startedForTag: string | undefined, token: number, latestToken: number, startedForView?: TwinView): boolean {
  return token === latestToken && !!startedForTag && s.current?.tag === startedForTag && (startedForView === undefined || s.view === startedForView);
}
