import { type JSX, useEffect, useMemo, useRef } from "react";
import { CHANGE_COLORS } from "../decorators/ChangesDecorator";
import { changesSummary } from "../lib/aggregate";
import { cssRGB, doseT, rampT } from "../lib/dose";
import { AGE_STOPS, ageRange } from "../lib/doseField";
import { LAYER_GROUPS, type LayerItem, type LayerKey } from "../lib/layers";
import { twinStore, useTwin } from "../TwinStore";

const tagOf = (v: number) => `v${String(v).padStart(3, "0")}`;
const sw = (rgb: readonly number[], outline = false) => (
  <span className="sw" style={outline ? { border: `2px solid rgb(${rgb.join(",")})`, background: "transparent" } : { background: `rgb(${rgb.join(",")})` }} />
);

/** What "Changes vs previous snapshot" shows for this snapshot, in words, with a key. */
function ChangesNote() {
  const data = useTwin((s) => s.data);
  const sum = useMemo(() => {
    if (!data) return undefined;
    const code = (id: string) => data.rooms.find((r) => r.room_id === id)?.code ?? id.slice(0, 8);
    return changesSummary(data.meta, data.diff, code);
  }, [data]);
  if (!sum) return null;
  const C = CHANGE_COLORS;
  return (
    <div className="b12-lnote" data-testid="changes-note">
      {sum.text}
      {data?.diff && (
        <div className="b12-key">
          {sum.up > 0 && <span>{sw(C.up)}dose up</span>}
          {sum.down > 0 && <span>{sw(C.down)}dose down</span>}
          {sum.compared > 0 && <span>{sw(C.compared)}compared, no significant change</span>}
          {sum.voxels > 0 && <span>{sw(C.voxels)}changed LiDAR voxels</span>}
          {sum.newRooms.length > 0 && <span>{sw(C.newRoom, true)}surveyed now, not last time</span>}
          {sum.removed > 0 && <span>{sw([242, 84, 91], true)}removed asset (ghost)</span>}
        </div>
      )}
      {data?.meta.aggregate && <div>In the aggregate view this is still survey {data.meta.tag} compared with the survey before it.</div>}
    </div>
  );
}

/** Legend for the aggregate's data-age layer, or why it is unavailable. */
function DataAgeNote() {
  const data = useTwin((s) => s.data);
  const range = data ? ageRange(data.planGrid) : undefined;
  if (!data?.meta.aggregate || !range) return <div className="b12-lnote">Switch to <b>Aggregate</b> in the top bar to see which survey each area&apos;s dose data comes from.</div>;
  const grad = `linear-gradient(to right, ${AGE_STOPS.map((c) => `rgb(${c.join(",")})`).join(", ")})`;
  return (
    <div className="b12-lnote">
      <div className="b12-agebar" style={{ background: grad }} />
      <div className="b12-agelabels"><span>{tagOf(range[0])} (oldest)</span><span>{tagOf(range[1])} (newest)</span></div>
      Each area shows the survey whose readings it uses; darker areas rely on older data.
    </div>
  );
}

function LayerToggle({ item, on, disabled }: { item: LayerItem; on: boolean; disabled?: boolean }) {
  return (
    <label className={`b12-tog ${disabled ? "off" : ""}`}>
      <input type="checkbox" checked={on && !disabled} disabled={disabled} aria-label={item.label}
        onChange={() => twinStore.setState((s) => ({ layers: { ...s.layers, [item.key]: !s.layers[item.key] } }))} />
      <span className="sw" style={{ background: item.color }} />{item.label}
    </label>
  );
}

const TICKS = [0.1, 1, 10, 100, 1000];

/** 256-px dose legend over the MVP ramp (0.05–2000 µSv/h, log). */
export function DoseLegend() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current, g = c?.getContext("2d");
    if (!c || !g) return;
    const W = c.width;
    g.clearRect(0, 0, W, c.height);
    for (let x = 0; x < W; x++) { g.fillStyle = cssRGB(rampT(x / (W - 1))); g.fillRect(x, 0, 1, 14); }
    g.fillStyle = "#8fa3b8"; g.font = "10px ui-monospace, monospace"; g.textAlign = "center";
    for (const v of TICKS) {
      const x = doseT(v) * (W - 1);
      g.fillRect(x, 14, 1, 4);
      g.fillText(String(v), Math.max(10, Math.min(W - 14, x)), 30);
    }
  }, []);
  return (
    <div className="b12-legend">
      <canvas ref={ref} width={256} height={34} />
      <div className="note">µSv/h · measured, IDW-interpolated · log scale 0.05–2000</div>
    </div>
  );
}

export function LayersWidget() {
  const layers = useTwin((s) => s.layers);
  const colorMode = useTwin((s) => s.colorMode);
  const cut = useTwin((s) => s.cutHeight);
  const isAggregate = useTwin((s) => !!s.data?.meta.aggregate);
  const extra: Partial<Record<LayerKey, JSX.Element>> = { changes: <ChangesNote />, dataAge: <DataAgeNote /> };
  return (
    <div className="b12-w b12-layers">
      <DoseLegend />
      {LAYER_GROUPS.map((g) => (
        <div key={g.layer} className="b12-lgroup">
          <div className="gname">{g.layer} <small>{g.sub}</small></div>
          {g.items.map((i) => (
            <div key={i.key}>
              <LayerToggle item={i} on={!!layers[i.key]} disabled={i.key === "dataAge" && !isAggregate} />
              {extra[i.key]}
            </div>
          ))}
        </div>
      ))}
      <h4>Point cloud</h4>
      <div className="b12-seg" role="group" aria-label="Point colour mode">
        {(["dose", "geometry", "room"] as const).map((m) => (
          <button key={m} className={colorMode === m ? "on" : ""} onClick={() => twinStore.setState({ colorMode: m })}>{m[0].toUpperCase() + m.slice(1)}</button>
        ))}
      </div>
      <label className="b12-cut">Section cut {cut.toFixed(1)} m
        <input type="range" min={0.2} max={4} step={0.1} value={cut} onChange={(e) => twinStore.setState({ cutHeight: Number(e.target.value) })} />
      </label>
    </div>
  );
}
