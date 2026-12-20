import { type IModelConnection, IpcApp } from "@itwin/core-frontend";
import { useSyncExternalStore } from "react";
import { twinChannel, type TwinIpc, type TwinView } from "../../common/TwinIpc";
import { activeBimPath } from "./lib/aggregate";
import { loadIdMap, loadTwinData } from "./loadTwinData";
import { acceptAttach, initialTwinState, resetForSnapshot, type TwinState } from "./storeState";
import { openTwinPanels } from "./widgets/TwinWidgetsProvider";

export const twinIpc = IpcApp.makeIpcProxy<TwinIpc>(twinChannel);

type Listener = () => void;

/** Tiny observable store for the twin UI, decorators and tools. */
export class TwinStore {
  private _state: TwinState = initialTwinState();
  private _listeners = new Set<Listener>();
  private _dropSelection?: () => void;
  private _attachToken = 0;

  public get state(): TwinState {
    return this._state;
  }

  public setState(patch: Partial<TwinState> | ((s: TwinState) => Partial<TwinState>)): void {
    const p = typeof patch === "function" ? patch(this._state) : patch;
    this._state = { ...this._state, ...p };
    this._listeners.forEach((l) => l());
  }

  public subscribe = (l: Listener): (() => void) => {
    this._listeners.add(l);
    return () => this._listeners.delete(l);
  };

  public async init(): Promise<void> {
    const [snapshots, initial, view] = await Promise.all([twinIpc.listSnapshots(), twinIpc.initialTag(), twinIpc.initialView()]);
    const current = snapshots.find((s) => s.tag === initial) ?? snapshots[snapshots.length - 1];
    this.setState({ snapshots, view: view ?? "snapshot" });
    if (current) this.setState(resetForSnapshot(this._state, current));
  }

  public async refreshSnapshots(): Promise<void> {
    const snapshots = await twinIpc.listSnapshots();
    const current = snapshots.find((s) => s.tag === this._state.current?.tag);
    this.setState({ snapshots, current });
  }

  public selectSnapshot(tag: string): void {
    const next = this._state.snapshots.find((s) => s.tag === tag);
    if (!next || next.tag === this._state.current?.tag) return;
    this._dropSelection?.();
    this._dropSelection = undefined;
    this.setState(resetForSnapshot(this._state, next));
  }

  /** Switch between the snapshot on its own and the aggregate of all surveys up to it (reopens the iModel). */
  public setView(view: TwinView): void {
    if (view === this._state.view) return;
    const cur = this._state.current;
    const reopen = !!cur && activeBimPath(cur, view) !== activeBimPath(cur, this._state.view);
    if (reopen) {
      this._dropSelection?.();
      this._dropSelection = undefined;
      this.setState({ ...resetForSnapshot(this._state, cur), view });
    } else {
      this.setState({ view });
    }
  }

  /** Called by the Viewer once the snapshot's IModelConnection is open. */
  public attach = async (iModel: IModelConnection): Promise<void> => {
    const token = ++this._attachToken, forTag = this._state.current?.tag, forView = this._state.view;
    const [data, ids] = await Promise.all([loadTwinData(iModel), loadIdMap(iModel)]);
    if (!acceptAttach(this._state, forTag, token, this._attachToken, forView)) return; // a newer snapshot/view was opened meanwhile
    this._dropSelection?.();
    const onSel = () => {
      const first = iModel.selectionSet.elements.values().next().value as string | undefined;
      this.setState({
        selection: first ? { elementId: first, kind: ids.kindOf.get(first) ?? "other", twinId: ids.twinOf.get(first) } : undefined,
      });
    };
    this._dropSelection = iModel.selectionSet.onChanged.addListener(onSel);
    this.setState({ iModel, data, ids, selection: undefined });
    // the frontstage is created after the connection opens; open our panels once it exists
    for (const ms of [0, 300, 1000, 2500]) setTimeout(openTwinPanels, ms);
  };
}

export const twinStore = new TwinStore();

export function useTwin<T>(sel: (s: TwinState) => T): T {
  return useSyncExternalStore(twinStore.subscribe, () => sel(twinStore.state));
}
