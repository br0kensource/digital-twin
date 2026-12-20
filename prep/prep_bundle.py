#!/usr/bin/env python3
"""
prep_bundle.py - turn a synth-facility survey bundle into per-snapshot prep folders
for the B12 iTwin.js twin (Group A, ENGM001 MDDP). Forked from twin-mvp/build_twin.py.

Usage:
    python3 prep/prep_bundle.py <path/to/bundle> <out_dir> [--name FACILITY] [--no-aggregate]

FACILITY is the display name used in the app and iModels (default: the bundle folder name).
For every snapshot after the first it also writes <out_dir>/<tag>_agg/: an aggregate of all surveys
up to that one, where the most recent survey covering an area wins (see AGG_RULE).

Writes <out_dir>/<tag>/ for every snapshot (tag = v001, v002, ...):
    meta.json rooms.json assets.json readings.json swabs.json air.json photos.json
    records.json legacy_ids.json documents.json coverage.json plan_grid.json
    trajectory.json diff.json points.bin photos/ approvals.jsonl

Only numpy is needed. Data honesty: the point-cloud PLY reader keeps only geometry and
segmentation columns. Every dose value is derived from the robot's measured
dose_readings.csv (inverse-distance weighting in log space).
"""
import csv
import json
import shutil
import sys
from pathlib import Path

import numpy as np

VOXEL_M = 0.09          # point cloud decimation (as MVP)
DOSE_LOG_MIN, DOSE_LOG_MAX = -2.0, 3.5   # log10 uSv/h range for 8-bit encoding
NEAR_PAD_M = 1.0        # "readings near an asset" pad (MVP readingsNearBox)
POINT_FIELDS = ("x", "y", "z", "cls", "room", "asset")
POINT_RECORD = np.dtype([("x", "<f4"), ("y", "<f4"), ("z", "<f4"),
                         ("dose", "u1"), ("room", "u1"), ("cls", "u1"), ("asset", "i1")])


# ---------------------------------------------------------------- helpers
def read_csv(p):
    with open(p, newline="") as f:
        return list(csv.DictReader(f))


def read_json(p):
    with open(p) as f:
        return json.load(f)


def read_jsonl(p):
    if not Path(p).exists():
        return []
    with open(p) as f:
        return [json.loads(line) for line in f if line.strip()]


def write_json(p, obj):
    Path(p).write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False))


def fnum(v, nd=3):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return round(x, nd)


def fopt(v):
    """float or None (empty string -> None), full precision."""
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def iopt(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def median_upper(vals):
    """MVP median rule: sorted[n >> 1]."""
    if not vals:
        return None
    s = sorted(vals)
    return s[len(s) >> 1]


PLY_TYPES = {"float": "<f4", "float32": "<f4", "double": "<f8", "float64": "<f8", "uchar": "u1", "uint8": "u1",
             "char": "i1", "int8": "i1", "ushort": "<u2", "uint16": "<u2", "short": "<i2", "int16": "<i2",
             "uint": "<u4", "uint32": "<u4", "int": "<i4", "int32": "<i4"}
RENAME = {"red": "r", "green": "g", "blue": "b", "class": "cls", "room_idx": "room", "asset_idx": "asset",
          "scan_id": "scan"}


def read_ply(p, keep=POINT_FIELDS):
    """Binary little-endian PLY vertex reader. The record layout comes from the header;
    only the `keep` columns are returned (a compact copy)."""
    with open(p, "rb") as f:
        fields = []
        while True:
            line = f.readline()
            if not line:
                raise ValueError(f"bad PLY header in {p}")
            parts = line.decode("ascii", "replace").split()
            if parts[:1] == ["property"] and len(parts) == 3:
                fields.append((RENAME.get(parts[2], parts[2]), PLY_TYPES[parts[1]]))
            if parts[:1] == ["end_header"]:
                break
        raw = np.frombuffer(f.read(), dtype=np.dtype(fields))
    names = [k for k in keep if k in raw.dtype.names]
    out = np.empty(len(raw), dtype=[(k, raw.dtype[k]) for k in names])
    for k in names:
        out[k] = raw[k]
    return out


def voxel_downsample(pts, voxel):
    key = np.floor(np.stack([pts["x"], pts["y"], pts["z"]], 1) / voxel).astype(np.int64)
    key = key - key.min(0)
    dims = key.max(0) + 1
    flat = (key[:, 0] * dims[1] + key[:, 1]) * dims[2] + key[:, 2]
    _, idx = np.unique(flat, return_index=True)
    return pts[np.sort(idx)]


def idw(qx, qy, rx, ry, rv, k=8, power=2.0, chunk=None):
    """Inverse-distance weighting in log-space from measured readings."""
    lv = np.log10(np.maximum(rv, 1e-3))
    if chunk is None:   # bound the query x reading matrices (~4M entries) so large aggregates fit in memory
        chunk = int(max(256, min(20000, 4_000_000 // max(1, len(rx)))))
    out = np.empty(len(qx), dtype=np.float64)
    for s in range(0, len(qx), chunk):
        dx = qx[s:s + chunk, None] - rx[None, :]
        dy = qy[s:s + chunk, None] - ry[None, :]
        d2 = dx * dx + dy * dy
        kk = min(k, len(rx))
        nn = np.argpartition(d2, kk - 1, axis=1)[:, :kk]
        dn = np.take_along_axis(d2, nn, 1)
        w = 1.0 / np.maximum(dn, 0.01) ** (power / 2)
        out[s:s + chunk] = (w * lv[nn]).sum(1) / w.sum(1)
    return 10 ** out


def dose_to_u8(v):
    lv = np.log10(np.maximum(v, 1e-3))
    return np.clip(np.round((lv - DOSE_LOG_MIN) / (DOSE_LOG_MAX - DOSE_LOG_MIN) * 254) + 1, 1, 255).astype(np.uint8)


# ---------------------------------------------------------------- layers
def build_points(pts, readings):
    pts = voxel_downsample(pts, VOXEL_M)
    rx = np.array([r["x"] for r in readings]); ry = np.array([r["y"] for r in readings])
    rv = np.array([r["v"] for r in readings])
    dose = idw(pts["x"].astype(np.float64), pts["y"].astype(np.float64), rx, ry, rv)
    rec = np.empty(len(pts), dtype=POINT_RECORD)
    for k in ("x", "y", "z"):
        rec[k] = pts[k]
    rec["dose"] = dose_to_u8(dose)
    rec["room"] = pts["room"].astype(np.uint8)
    rec["cls"] = pts["cls"].astype(np.uint8)
    rec["asset"] = pts["asset"].astype(np.int8)
    return rec


def build_readings(snap, room_code, asset_code):
    out = []
    for r in read_csv(snap / "dose_readings.csv"):
        out.append({
            "id": r["reading_id"], "t": fnum(r["t"], 1), "ts": r["timestamp"],
            "x": fnum(r["x"]), "y": fnum(r["y"]), "z": fnum(r["z"]),
            "h": fnum(r["detector_height_m"], 3), "instrument": r["instrument_id"],
            "v": float(r["value_uSvh"]), "u": fnum(r["u_k1_uSvh"], 4),
            "room": r["room_id"] or None, "asset": r["nearest_asset_id"] or None,
            "room_code": room_code.get(r["room_id"]), "asset_code": asset_code.get(r["nearest_asset_id"]),
            "flags": r["flags"] or None, "dwell": r["dwell"] == "True",
            "nuc": r["nuclides_identified"] or None, "conf": r["id_confidence"] or None,
        })
    return out


def build_plan(snap, pts, rooms):
    meta = read_json(snap / "coverage/plan_L0.json")
    g = np.load(snap / "coverage/plan_L0.npy")
    plan = g["plan"].astype(np.uint8)
    dcov = g["dose_covered"].astype(np.uint8)
    ox, oy = meta["origin"]; cs = meta["cell_size_m"]
    H, W = plan.shape
    doors = detect_doors(pts, rooms)
    walk = walk_grid(plan, doors, ox, oy, cs)
    return {"origin": [ox, oy], "cell": cs, "w": int(W), "h": int(H), "codes": meta["codes"],
            "plan": plan.ravel().tolist(), "dose_covered": dcov.ravel().tolist(), "walk": walk.ravel().tolist(),
            "doors": doors}


def detect_doors(pts, rooms):
    """Door openings: gaps in LiDAR wall points along shared room boundaries."""
    wall = pts[(pts["cls"] == 2) & (pts["z"] > 0.3) & (pts["z"] < 1.8)]
    doors = []
    R = [(r, float(r["x_min"]), float(r["y_min"]), float(r["x_max"]), float(r["y_max"])) for r in rooms]
    for i in range(len(R)):
        for j in range(i + 1, len(R)):
            a, b = R[i], R[j]
            for (lo, hi, axis) in [(a[4], b[2], "y"), (b[4], a[2], "y"), (a[3], b[1], "x"), (b[3], a[1], "x")]:
                gap = hi - lo
                if not (0 < gap < 0.8):
                    continue
                if axis == "y":
                    s0, s1 = max(a[1], b[1]), min(a[3], b[3])
                    sel = wall[(wall["y"] > lo - 0.1) & (wall["y"] < hi + 0.1) & (wall["x"] > s0) & (wall["x"] < s1)]
                    coord = sel["x"]
                else:
                    s0, s1 = max(a[2], b[2]), min(a[4], b[4])
                    sel = wall[(wall["x"] > lo - 0.1) & (wall["x"] < hi + 0.1) & (wall["y"] > s0) & (wall["y"] < s1)]
                    coord = sel["y"]
                if s1 - s0 < 0.6:
                    continue
                bins = np.arange(s0, s1 + 1e-6, 0.1)
                c, _ = np.histogram(coord, bins)
                empty = c == 0
                best, run, start, bs = 0, 0, 0, 0
                for k, e in enumerate(empty):
                    if e:
                        if run == 0:
                            start = k
                        run += 1
                        if run > best:
                            best, bs = run, start
                    else:
                        run = 0
                if best * 0.1 >= 0.6:
                    d0, d1 = bins[bs] + 0.05, bins[bs + best] - 0.05
                    doors.append({"rooms": [a[0]["room_id"], b[0]["room_id"]], "axis": axis,
                                  "from": round(float(d0), 2), "to": round(float(d1), 2),
                                  "lo": round(float(lo), 2), "hi": round(float(hi), 2),
                                  "source": "inferred from LiDAR wall gap"})
    return doors


def walk_grid(plan, doors, ox, oy, cs):
    """Walkable cells (seen or occluded floor) plus door cells (2) through wall gaps."""
    H, W = plan.shape
    walk = ((plan == 1) | (plan == 2)).astype(np.uint8)
    for d in doors:
        if d["axis"] == "y":
            xs = np.arange(d["from"], d["to"], cs / 2); ys = np.arange(d["lo"] - cs, d["hi"] + cs, cs / 2)
        else:
            ys = np.arange(d["from"], d["to"], cs / 2); xs = np.arange(d["lo"] - cs, d["hi"] + cs, cs / 2)
        for x in xs:
            for y in ys:
                ix, iy = int((x - ox) / cs), int((y - oy) / cs)
                if 0 <= ix < W and 0 <= iy < H and plan[iy, ix] == 0:
                    walk[iy, ix] = 2   # door cell
    return walk


def plan_dose_field(plan, readings):
    W, H, cs = plan["w"], plan["h"], plan["cell"]
    ox, oy = plan["origin"]
    xs = ox + (np.arange(W) + 0.5) * cs; ys = oy + (np.arange(H) + 0.5) * cs
    gx, gy = np.meshgrid(xs, ys)
    rx = np.array([r["x"] for r in readings]); ry = np.array([r["y"] for r in readings]); rv = np.array([r["v"] for r in readings])
    d = idw(gx.ravel(), gy.ravel(), rx, ry, rv).reshape(H, W)
    near = np.full(H * W, 1e9)
    for s in range(0, len(rx), 200):
        dd = (gx.ravel()[:, None] - rx[None, s:s + 200]) ** 2 + (gy.ravel()[:, None] - ry[None, s:s + 200]) ** 2
        near = np.minimum(near, dd.min(1))
    near_dm = np.minimum(np.sqrt(near) * 10, 255).astype(np.uint8)   # MVP quantisation (0.1 m, floor)
    return {"dose": d.astype(np.float32).ravel().tolist(),
            "near_m": [int(v) / 10 for v in near_dm.ravel()]}


def build_photos(snap, out_dir):
    (out_dir / "photos").mkdir(parents=True, exist_ok=True)
    out = []
    for r in read_csv(snap / "photos/index.csv"):
        item = {"id": r["photo_id"], "x": fnum(r["x"]), "y": fnum(r["y"]), "z": fnum(r["z"]),
                "yaw": fnum(r["yaw"], 1), "room": r["room_id"] or None,
                "assets": [a for a in r["asset_ids"].split(";") if a], "hfov": fnum(r["hfov_deg"], 1)}
        for key, col, ext in (("rgb", "file", "jpg"), ("gamma", "gamma_file", "png"), ("thermal", "thermal_preview_file", "png")):
            src = snap / "photos" / r[col]
            if not r[col] or not src.exists():
                continue
            rel = f"photos/{r['photo_id']}-{key}.{ext}"
            shutil.copyfile(src, out_dir / rel)
            item[key] = rel
        out.append(item)
    return out


def build_swabs(snap):
    best = {}
    for r in read_csv(snap / "swabs.csv"):
        s = best.setdefault(r["swab_id"], {"id": r["swab_id"], "x": fnum(r["x"]), "y": fnum(r["y"]), "z": fnum(r["z"]),
                                           "surface": r["surface"], "room": r["room_id"] or None,
                                           "asset": r["asset_id"] or None, "area_cm2": fnum(r["area_cm2"], 1),
                                           "lab": r["lab_id"], "sampled": r["sampled_at"], "results": []})
        s["results"].append({"nuc": r["nuclide"], "Bq": fnum(r["activity_Bq"], 4), "mda": fnum(r["mda_Bq"], 4),
                             "below_mda": "below_mda" in (r["flags"] or "")})
    for s in best.values():
        det = [x for x in s["results"] if not x["below_mda"]]
        s["detected"] = sorted(det, key=lambda x: -(x["Bq"] or 0))
        s["max_Bq_cm2"] = round(max([(x["Bq"] or 0) for x in det], default=0) / (s["area_cm2"] or 100), 5)
    return list(best.values())


def build_air(snap):
    out = {}
    for r in read_csv(snap / "air_samples.csv"):
        s = out.setdefault(r["sample_id"], {"id": r["sample_id"], "sampler": r["sampler_id"], "type": r["sampler_type"],
                                            "room": r["room_id"] or None, "x": fnum(r["x"]), "y": fnum(r["y"]),
                                            "z": fnum(r["z"]), "volume_m3": fnum(r["volume_m3"], 3), "results": []})
        s["results"].append({"nuc": r["nuclide"], "c": fnum(r["concentration_Bq_m3"], 4), "mda": fnum(r["mda_Bq_m3"], 4),
                             "below_mda": "below_mda" in (r["flags"] or "")})
    return list(out.values())


def georeference_ga(svg, rooms, legacy_ids, assets):
    """Fit the legacy GA drawing (SVG px) to the survey frame using room outlines,
    then express every drawn item in metres so it can be overlaid on the twin."""
    import re
    rects = [(m.start(), *map(float, m.groups())) for m in re.finditer(
        r'<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"', svg)]
    texts = [(m.start(), float(m.group(1)), float(m.group(2)), m.group(3)) for m in re.finditer(
        r'<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]+)</text>', svg)]
    items = []
    for pos, x, y, w, h in rects:
        nxt = [t for t in texts if t[0] > pos]
        if nxt:
            items.append({"label": nxt[0][3].strip(), "px": [x, y, w, h]})
    by_code = {r["code"]: r for r in rooms}
    A = []
    for it in items:
        r = by_code.get(it["label"])
        if r:
            x, y, w, h = it["px"]
            A.append((x, float(r["x_min"]), y, float(r["y_max"])))
            A.append((x + w, float(r["x_max"]), y + h, float(r["y_min"])))
    if len(A) < 2:
        return None
    px = np.array([a[0] for a in A]); mx = np.array([a[1] for a in A])
    py = np.array([a[2] for a in A]); my = np.array([a[3] for a in A])
    sx, ox = np.polyfit(px, mx, 1); sy, oy = np.polyfit(py, my, 1)
    tag_to_obj = {}
    for lid in legacy_ids:
        tag_to_obj.setdefault(lid["value"], []).append((lid["object_id"], lid["object_kind"], lid["confidence"]))
    for a in assets:
        tag_to_obj.setdefault(a["code"], [(a["asset_id"], "asset", "confirmed")])
    for r in rooms:
        tag_to_obj.setdefault(r["code"], [(r["room_id"], "room", "confirmed")])
    centre = {a["asset_id"]: (float(a["centroid_x"]), float(a["centroid_y"])) for a in assets}
    for r in rooms:
        centre[r["room_id"]] = ((float(r["x_min"]) + float(r["x_max"])) / 2, (float(r["y_min"]) + float(r["y_max"])) / 2)
    out = []
    for it in items:
        x, y, w, h = it["px"]
        xa, xb = sorted([sx * x + ox, sx * (x + w) + ox]); ya, yb = sorted([sy * y + oy, sy * (y + h) + oy])
        cands = tag_to_obj.get(it["label"], [])
        cx, cy = (xa + xb) / 2, (ya + yb) / 2
        scored = sorted(({"object_id": o, "kind": k, "tag_confidence": c,
                          "offset_m": round(float(np.hypot(centre[o][0] - cx, centre[o][1] - cy)), 3) if o in centre else None}
                         for o, k, c in cands), key=lambda d: (d["offset_m"] is None, d["offset_m"] or 0))
        best = scored[0] if scored else None
        out.append({"label": it["label"], "x_min": round(xa, 3), "x_max": round(xb, 3), "y_min": round(ya, 3), "y_max": round(yb, 3),
                    "object_id": best["object_id"] if best else None, "kind": best["kind"] if best else None,
                    "tag_confidence": best["tag_confidence"] if best else None,
                    "offset_m": best["offset_m"] if best else None, "candidates": scored})
    return {"scale": [round(sx, 5), round(sy, 5)], "offset": [round(ox, 4), round(oy, 4)],
            "fit_residual_m": round(float(np.sqrt(np.mean((sx * px + ox - mx) ** 2 + (sy * py + oy - my) ** 2))), 4),
            "items": out}


def build_documents(bundle):
    docs = []
    ddir = bundle / "documents"
    reg = bundle / "registry"
    rooms = read_csv(reg / "rooms.csv") if (reg / "rooms.csv").exists() else []
    legacy = read_csv(reg / "legacy_ids.csv") if (reg / "legacy_ids.csv").exists() else []
    assets = read_csv(reg / "assets.csv") if (reg / "assets.csv").exists() else []
    for r in read_csv(ddir / "index.csv"):
        d = dict(r)
        d["valid_from_version"] = iopt(r.get("valid_from_version")) or 1
        d["valid_to_version"] = iopt(r.get("valid_to_version"))
        f = ddir / r["file"]
        if f.exists():
            d["content"] = f.read_text()
            if r["format"] == "svg" and r["kind"] == "ga":
                d["georef"] = georeference_ga(d["content"], rooms, legacy, assets)
        if r.get("companion_file") and (ddir / r["companion_file"]).exists():
            d["companion"] = read_json(ddir / r["companion_file"])
        docs.append(d)
    return docs


def build_diffs(bundle):
    out = []
    ddir = bundle / "diffs"
    if not ddir.exists():
        return out
    changed_fields = ("x", "y", "z")
    for d in sorted(ddir.iterdir()):
        if not (d / "diff.json").exists():
            continue
        j = read_json(d / "diff.json")
        j["cells"] = [{"x": fnum(r["x"], 3), "y": fnum(r["y"], 3), "a": fnum(r["D_A"], 4), "b": fnum(r["D_B"], 4),
                       "delta": fnum(r["delta"], 4), "ratio": fnum(r["ratio"], 3), "sig": r["significant"] == "True",
                       "room": r["room_id"] or None} for r in read_csv(d / "dose_diff.csv")]
        vox = []
        if (d / "changed_voxels.ply").exists():
            v = read_ply(d / "changed_voxels.ply", keep=changed_fields)
            vox = np.round(np.stack([v["x"], v["y"], v["z"]], 1).astype(np.float64), 2).tolist()
        j["changed_voxels"] = vox
        j["id"] = d.name
        out.append(j)
    return out


def coverage_rows(rows):
    out = []
    for r in rows:
        o = {}
        for k, v in r.items():
            if k in ("room_id", "asset_id", "last_surveyed"):
                o[k] = v or None
            elif k == "surveyed":
                o[k] = v == "True"
            else:
                o[k] = fopt(v)
        out.append(o)
    return out


# ---------------------------------------------------------------- snapshot
def level_label(reg_dirs, rooms_csv):
    """Display label for the facility level(s): codes from levels.csv, else the rooms' level index (0 = G)."""
    for reg in reg_dirs:
        if (reg / "levels.csv").exists():
            rows = sorted(read_csv(reg / "levels.csv"), key=lambda r: int(r.get("index") or 0))
            codes = [r.get("code") or r.get("index") for r in rows]
            if codes:
                return ", ".join(codes)
    idx = sorted({r["level"] for r in rooms_csv if r.get("level") not in (None, "")}, key=lambda v: float(v))
    return ", ".join("G" if float(v) == 0 else v for v in idx) or None


def build_snapshot(bundle, vdir, out_dir, ds, documents, diffs, dd_map, name=None):
    snap = bundle / "snapshots" / vdir
    out_dir.mkdir(parents=True, exist_ok=True)
    meta_raw = read_json(snap / "metadata.json")
    meta_raw.pop("files", None)
    version = int(meta_raw.get("survey_version") or int(vdir.lstrip("v")))
    sha = {s["version"]: s["manifest_sha256"] for s in ds["snapshots"]}.get(version)
    reg = snap / "registry"
    rooms_csv = read_csv(reg / "rooms.csv")
    assets_csv = read_csv(reg / "assets.csv")
    legacy_ids = read_csv(reg / "legacy_ids.csv")
    room_code = {r["room_id"]: r["code"] for r in rooms_csv}
    asset_code = {a["asset_id"]: a["code"] for a in assets_csv}
    readings = build_readings(snap, room_code, asset_code)
    print(f"  {vdir}: {len(readings)} readings, reading point cloud ...", flush=True)

    pts = read_ply(snap / "pointcloud.ply")
    plan = build_plan(snap, pts, rooms_csv)
    plan.update(plan_dose_field(plan, readings))

    cov_rooms = {c["room_id"]: c for c in coverage_rows(read_csv(snap / "coverage/rooms.csv"))}
    cov_assets = {c["asset_id"]: c for c in coverage_rows(read_csv(snap / "coverage/assets.csv"))}
    vent = {v["room_id"]: v for v in read_csv(snap / "environment/ventilation.csv")} \
        if (snap / "environment/ventilation.csv").exists() else {}

    docs = [d for d in documents if d["valid_from_version"] <= version and
            (d["valid_to_version"] is None or d["valid_to_version"] > version)]
    ga = next((d for d in docs if d["kind"] == "ga" and d.get("georef")), None)
    ga_offset = {}
    if ga:
        for it in ga["georef"]["items"]:
            if it["kind"] == "asset" and it["object_id"]:
                ga_offset.setdefault(it["object_id"], it["offset_m"])

    rooms = []
    for r in rooms_csv:
        vals = [x["v"] for x in readings if x["room"] == r["room_id"]]
        c = cov_rooms.get(r["room_id"], {})
        v = vent.get(r["room_id"], {})
        dd = dd_map.get(r["room_id"], {})
        rooms.append({
            "room_id": r["room_id"], "idx": int(r["idx"]), "code": r["code"], "room_type": r["room_type"],
            "level": r["level"], **{k: float(r[k]) for k in ("x_min", "y_min", "z_min", "x_max", "y_max", "z_max")},
            "accessible": r["accessible"] == "True",
            "surface_seen_pct": c.get("surface_seen_pct"), "plan_seen_pct": c.get("plan_seen_pct"),
            "dose_covered_pct": c.get("dose_covered_pct"),
            "vent_zone": v.get("zone"), "pressure_pa": fopt(v.get("pressure_pa")),
            "max_dose": max(vals) if vals else None, "median_dose": median_upper(vals), "n_readings": len(vals),
            "dd_term_id": dd.get("dd_term_id") or None, "nda_dd_id": dd.get("nda_dd_id") or None,
        })

    assets = []
    for a in assets_csv:
        box = {k: float(a[k]) for k in ("x_min", "y_min", "z_min", "x_max", "y_max", "z_max")}
        valid_to = iopt(a["valid_to_version"])
        near = [x["v"] for x in readings
                if box["x_min"] - NEAR_PAD_M <= x["x"] <= box["x_max"] + NEAR_PAD_M
                and box["y_min"] - NEAR_PAD_M <= x["y"] <= box["y_max"] + NEAR_PAD_M]
        tags = [f'{lid["value"]} ({lid["confidence"]})' for lid in legacy_ids if lid["object_id"] == a["asset_id"]]
        dd = dd_map.get(a["asset_id"], {})
        active = valid_to is None or valid_to > version
        assets.append({
            "asset_id": a["asset_id"], "idx": int(a["idx"]), "code": a["code"], "room_id": a["room_id"],
            "asset_type": a["asset_type"], "material": a["material"], **box,
            **{k: float(a[k]) for k in ("centroid_x", "centroid_y", "centroid_z")},
            "valid_from_version": iopt(a["valid_from_version"]) or 1, "valid_to_version": valid_to, "active": active,
            "surface_seen_pct": cov_assets.get(a["asset_id"], {}).get("surface_seen_pct"),
            "max_dose_nearby": (max(near) if near else None) if active else None,
            "ga_offset_m": ga_offset.get(a["asset_id"]),
            "legacy_tags": ", ".join(tags), "dd_term_id": dd.get("dd_term_id") or None,
        })

    traj = read_csv(snap / "trajectory.csv")
    stations = {}
    for r in traj:
        if r["station_id"]:
            stations.setdefault(r["station_id"], {"id": r["station_id"], "x": fnum(r["x"], 2), "y": fnum(r["y"], 2)})

    diff = next((d for d in diffs if d.get("to_version") == version), None)
    changes = read_json(snap / "changes.json").get("changes", []) if (snap / "changes.json").exists() else []

    files = {
        "meta": {"tag": vdir, "version": version, "snapshot_id": meta_raw["snapshot_id"],
                 "parent_snapshot_id": meta_raw.get("parent_snapshot_id"), "manifest_sha256": sha,
                 "dataset_id": ds.get("dataset_id"), "synthetic_notice": ds.get("synthetic_notice"),
                 "readme": (bundle / "SYNTHETIC_README.txt").read_text() if (bundle / "SYNTHETIC_README.txt").exists() else "",
                 "metadata": meta_raw, "changes": changes,
                 "facility": {"name": name or bundle.resolve().name,
                              "level": level_label([reg, bundle / "registry"], rooms_csv)}},
        "rooms": rooms,
        "assets": assets,
        "readings": readings,
        "swabs": build_swabs(snap),
        "air": build_air(snap),
        "photos": build_photos(snap, out_dir),
        "records": read_jsonl(reg / "records.jsonl"),
        "legacy_ids": legacy_ids,
        "documents": docs,
        "coverage": {"rooms": list(cov_rooms.values()), "assets": list(cov_assets.values()),
                     "blind_spots": read_json(snap / "coverage/blind_spots.geojson"),
                     "summary": meta_raw.get("coverage_summary")},
        "plan_grid": plan,
        "trajectory": {"points": [[fnum(r["x"], 2), fnum(r["y"], 2), fnum(r["z"], 2)] for r in traj[::8]],
                       "stations": list(stations.values())},
        "diff": diff,
    }
    for name, obj in files.items():
        write_json(out_dir / f"{name}.json", obj)
    print(f"  {vdir}: building point cloud from {len(pts):,} points ...", flush=True)
    dec = voxel_downsample(pts, VOXEL_M)
    (out_dir / "points.bin").write_bytes(build_points(dec, readings).tobytes())
    src = snap / "approvals.jsonl"
    (out_dir / "approvals.jsonl").write_bytes(src.read_bytes() if src.exists() else b"")
    log = read_jsonl(src)
    # everything the aggregate builder needs, kept in memory (decimated points only)
    return {"tag": vdir, "version": version, "out_dir": out_dir, "files": files, "pts": dec,
            "status": log[-1].get("status") if log else (meta_raw.get("approval") or {}).get("status"),
            "near": np.asarray(plan["near_m"]), "plan_codes": np.asarray(plan["plan"], dtype=np.uint8),
            "dose_covered": np.asarray(plan["dose_covered"], dtype=np.uint8),
            "cov_rooms": cov_rooms, "cov_assets": cov_assets}


# ---------------------------------------------------------------- aggregate
AGG_DOSE_RADIUS_M = 1.5     # a survey "covers" dose within this distance of its readings (= the app's extrapolation fade)
AGG_SAMPLE_RADIUS_M = 1.0   # a later swab or photo within this distance supersedes an earlier one
AGG_RULE = ("Per 0.25 m plan cell, the most recent survey that covered it wins: dose readings from the latest survey "
            f"with a reading within {AGG_DOSE_RADIUS_M} m, LiDAR points from the latest survey that saw the cell. "
            f"Swabs and photos are kept unless a later survey sampled within {AGG_SAMPLE_RADIUS_M} m; air samplers "
            "show their latest sample. Registry, records and documents come from the latest survey. "
            "Rejected surveys are left out.")


def cell_index(plan, x, y):
    W, H, cs = plan["w"], plan["h"], plan["cell"]
    ox, oy = plan["origin"]
    ix = np.clip(np.floor((np.asarray(x, dtype=np.float64) - ox) / cs).astype(np.int64), 0, W - 1)
    iy = np.clip(np.floor((np.asarray(y, dtype=np.float64) - oy) / cs).astype(np.int64), 0, H - 1)
    return iy * W + ix


def latest_by_location(groups, radius):
    """groups[i] = items of survey i (oldest first). Keep an item unless a later survey has one within radius."""
    kept = []
    for i, items in enumerate(groups):
        later = np.array([(it["x"], it["y"]) for g in groups[i + 1:] for it in g], dtype=np.float64).reshape(-1, 2)
        for it in items:
            if not len(later) or ((later[:, 0] - it["x"]) ** 2 + (later[:, 1] - it["y"]) ** 2).min() >= radius ** 2:
                kept.append((i, it))
    return kept


def blind_spot_features(codes2d, rooms, plan):
    """Cells inside a room never seen by any survey (plan code 2), as row-run rectangles grouped per room."""
    H, W = codes2d.shape
    cs = plan["cell"]; ox, oy = plan["origin"]
    xs = ox + (np.arange(W) + 0.5) * cs; ys = oy + (np.arange(H) + 0.5) * cs
    taken = np.zeros((H, W), dtype=bool)
    feats, total = [], 0
    for r in rooms:
        inside = ((xs[None, :] >= r["x_min"]) & (xs[None, :] <= r["x_max"]) & (ys[:, None] >= r["y_min"]) & (ys[:, None] <= r["y_max"]))
        m = inside & ~taken & (codes2d == 2)
        taken |= inside
        if not m.any():
            continue
        polys = []
        for iy in np.nonzero(m.any(1))[0]:
            row = np.concatenate([[False], m[iy], [False]])
            edges = np.flatnonzero(row[1:] != row[:-1])
            for a, b in zip(edges[::2], edges[1::2]):
                x0, x1 = round(ox + a * cs, 3), round(ox + b * cs, 3)
                y0, y1 = round(oy + iy * cs, 3), round(oy + (iy + 1) * cs, 3)
                polys.append([[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]])
        n = int(m.sum()); total += n
        feats.append({"type": "Feature", "geometry": {"type": "MultiPolygon", "coordinates": polys},
                      "properties": {"blind_spot_id": f"agg-blind-{len(feats) + 1:05d}", "kind": "not_seen_by_any_survey",
                                     "room_id": r["room_id"], "area_m2": round(n * cs * cs, 4)}})
    return {"type": "FeatureCollection", "features": feats}, total * cs * cs


def build_aggregate(states, out_dir, excluded):
    """Composite twin through the last state: see AGG_RULE. states are ordered oldest first."""
    last = states[-1]
    F = last["files"]
    plan0 = F["plan_grid"]
    for s in states:
        g = s["files"]["plan_grid"]
        if (g["w"], g["h"], g["cell"], list(g["origin"])) != (plan0["w"], plan0["h"], plan0["cell"], list(plan0["origin"])):
            print(f"  {last['tag']}_agg: skipped, plan grid of {s['tag']} does not line up with {last['tag']}", flush=True)
            return False
    if out_dir.exists():
        shutil.rmtree(out_dir)
    (out_dir / "photos").mkdir(parents=True)
    n = plan0["w"] * plan0["h"]

    # ---- per-cell ownership: latest survey wins
    dose_owner = np.full(n, -1); geo_owner = np.full(n, -1)
    for i, s in enumerate(states):
        dose_owner[s["near"] <= AGG_DOSE_RADIUS_M] = i
        geo_owner[np.unique(cell_index(plan0, s["pts"]["x"], s["pts"]["y"]))] = i

    readings, pts_parts, used = [], [], {}
    for i, s in enumerate(states):
        rs = s["files"]["readings"]
        own = dose_owner[cell_index(plan0, [r["x"] for r in rs], [r["y"] for r in rs])] if rs else []
        mine = [dict(r, src=s["tag"]) for r, o in zip(rs, own) if o == i]
        p = s["pts"][geo_owner[cell_index(plan0, s["pts"]["x"], s["pts"]["y"])] == i]
        readings += mine; pts_parts.append(p)
        used[s["tag"]] = {"readings": len(mine), "points": int(len(p)), "dose_cells": int((dose_owner == i).sum())}
    pts = np.concatenate(pts_parts)

    # ---- plan grid: latest codes, but floor seen by any survey stays seen; doors from every survey
    codes = last["plan_codes"].copy()
    seen_any = np.zeros(n, dtype=bool); dcov = np.zeros(n, dtype=np.uint8)
    for s in states:
        seen_any |= s["plan_codes"] == 1
        dcov |= s["dose_covered"]
    codes[seen_any & (codes == 2)] = 1
    doors = {}
    for s in states:
        for d in s["files"]["plan_grid"]["doors"]:
            doors[(tuple(sorted(d["rooms"])), d["axis"], round(d["lo"], 1))] = d
    doors = list(doors.values())
    codes2d = codes.reshape(plan0["h"], plan0["w"])
    walk = walk_grid(codes2d, doors, plan0["origin"][0], plan0["origin"][1], plan0["cell"])
    plan = {"origin": plan0["origin"], "cell": plan0["cell"], "w": plan0["w"], "h": plan0["h"], "codes": plan0["codes"],
            "plan": codes.tolist(), "dose_covered": dcov.tolist(), "walk": walk.ravel().tolist(), "doors": doors,
            "owner": [states[o]["version"] if o >= 0 else 0 for o in dose_owner]}
    plan.update(plan_dose_field(plan, readings))

    # ---- samples
    swabs = [dict(sw, src=states[i]["tag"]) for i, sw in latest_by_location([s["files"]["swabs"] for s in states], AGG_SAMPLE_RADIUS_M)]
    latest_sampler = {}
    for i, s in enumerate(states):
        for a in s["files"]["air"]:
            latest_sampler[a["sampler"]] = i
    air = [dict(a, src=s["tag"]) for i, s in enumerate(states) for a in s["files"]["air"] if latest_sampler[a["sampler"]] == i]
    photos = []
    for i, ph in latest_by_location([s["files"]["photos"] for s in states], AGG_SAMPLE_RADIUS_M):
        s = states[i]
        item = dict(ph, id=f"{s['tag']}-{ph['id']}", src=s["tag"])   # photo ids repeat between surveys
        for key in ("rgb", "gamma", "thermal"):
            if ph.get(key):
                rel = f"photos/{item['id']}-{key}.{ph[key].rsplit('.', 1)[-1]}"
                shutil.copyfile(s["out_dir"] / ph[key], out_dir / rel)
                item[key] = rel
        photos.append(item)

    for kind, items in (("swabs", swabs), ("air", air), ("photos", photos)):
        for it in items:
            used[it["src"]][kind] = used[it["src"]].get(kind, 0) + 1

    # ---- coverage: latest survey that surveyed each room / saw each asset
    cov_rooms, cov_assets = {}, {}
    for s in states:
        for rid, c in s["cov_rooms"].items():
            prev = cov_rooms.get(rid)
            if c.get("surveyed") or not (prev and prev.get("surveyed")):
                cov_rooms[rid] = dict(c, src=s["tag"] if c.get("surveyed") else None)
        for aid, c in s["cov_assets"].items():
            if (c.get("surface_seen_pct") or 0) > 0 or aid not in cov_assets:
                cov_assets[aid] = dict(c)
    blind, blind_area = blind_spot_features(codes2d, F["rooms"], plan)
    in_rooms = np.zeros(n, dtype=bool)
    xs = plan0["origin"][0] + ((np.arange(n) % plan0["w"]) + 0.5) * plan0["cell"]
    ys = plan0["origin"][1] + ((np.arange(n) // plan0["w"]) + 0.5) * plan0["cell"]
    for r in F["rooms"]:
        in_rooms |= (xs >= r["x_min"]) & (xs <= r["x_max"]) & (ys >= r["y_min"]) & (ys <= r["y_max"])
    floor = in_rooms & ((codes == 1) | (codes == 2))
    last_summary = F["coverage"]["summary"] or {}
    summary = {"rooms_surveyed": sum(1 for c in cov_rooms.values() if c.get("surveyed")),
               "rooms_inaccessible": last_summary.get("rooms_inaccessible", 0),
               "blind_spot_area_m2": round(blind_area, 4),
               "surface_seen_pct": None,   # per-survey surface coverage cannot be combined honestly
               "floor_seen_pct": round(100.0 * float((floor & (codes == 1)).sum()) / max(1, int(floor.sum())), 2)}

    # ---- rooms and assets from the latest registry, dose stats from the composite readings
    rooms = []
    for r in F["rooms"]:
        vals = [x["v"] for x in readings if x["room"] == r["room_id"]]
        c = cov_rooms.get(r["room_id"], {})
        rooms.append(dict(r, surface_seen_pct=c.get("surface_seen_pct"), plan_seen_pct=c.get("plan_seen_pct"),
                          dose_covered_pct=c.get("dose_covered_pct"), last_surveyed=c.get("src"),
                          max_dose=max(vals) if vals else None, median_dose=median_upper(vals), n_readings=len(vals)))
    assets = []
    for a in F["assets"]:
        near = [x["v"] for x in readings
                if a["x_min"] - NEAR_PAD_M <= x["x"] <= a["x_max"] + NEAR_PAD_M
                and a["y_min"] - NEAR_PAD_M <= x["y"] <= a["y_max"] + NEAR_PAD_M]
        assets.append(dict(a, surface_seen_pct=cov_assets.get(a["asset_id"], {}).get("surface_seen_pct"),
                           max_dose_nearby=(max(near) if near else None) if a["active"] else None))

    meta = dict(F["meta"])
    meta["metadata"] = dict(meta["metadata"], coverage_summary=summary,
                            counts=dict(meta["metadata"].get("counts") or {}, dose_readings=len(readings),
                                        photos=len(photos), points=int(len(pts))))
    meta["aggregate"] = {"through": last["tag"], "rule": AGG_RULE,
                         "sources": [{"tag": s["tag"], "version": s["version"], "status": s["status"], **used[s["tag"]]}
                                     for s in states],
                         "excluded": excluded}
    files = dict(F, meta=meta, rooms=rooms, assets=assets, readings=readings, swabs=swabs, air=air, photos=photos,
                 coverage={"rooms": list(cov_rooms.values()), "assets": list(cov_assets.values()),
                           "blind_spots": blind, "summary": summary},
                 plan_grid=plan,
                 trajectory=dict(F["trajectory"], history=[{"tag": s["tag"], "points": s["files"]["trajectory"]["points"]}
                                                           for s in states[:-1]]))
    for name, obj in files.items():
        write_json(out_dir / f"{name}.json", obj)
    print(f"  {last['tag']}_agg: {len(states)} surveys -> {len(readings)} readings, {len(pts):,} points ...", flush=True)
    (out_dir / "points.bin").write_bytes(build_points(pts, readings).tobytes())
    return True


def prep_bundle(bundle, out, name=None, aggregate=True):
    bundle, out = Path(bundle).expanduser(), Path(out).expanduser()
    out.mkdir(parents=True, exist_ok=True)
    ds = read_json(bundle / "dataset.json")
    documents = build_documents(bundle)
    diffs = build_diffs(bundle)
    dd_map = {r["object_id"]: r for r in read_csv(bundle / "dictionary/dd_mapping.csv")} \
        if (bundle / "dictionary/dd_mapping.csv").exists() else {}
    tags = sorted(p.name for p in (bundle / "snapshots").iterdir() if p.is_dir())
    states = []
    for vdir in tags:
        target = out / vdir
        if target.exists():
            shutil.rmtree(target)
        states.append(build_snapshot(bundle, vdir, target, ds, documents, diffs, dd_map, name))
    for i, use, excluded in (aggregate_jobs(states) if aggregate else []):
        agg_dir = out / f"{states[i]['tag']}_agg"
        if agg_dir.exists():
            shutil.rmtree(agg_dir)
        if use is None:
            print(f"  {states[i]['tag']}_agg: skipped, {states[i]['tag']} was rejected at review", flush=True)
            continue
        build_aggregate(use, agg_dir, excluded)
    return tags


def aggregate_jobs(states):
    """(index, surveys to combine, excluded) for every snapshot after the first. Rejected surveys are left out;
    a rejected snapshot gets no aggregate of its own (use is None)."""
    jobs = []
    for i in range(1, len(states)):
        if states[i]["status"] == "rejected":
            jobs.append((i, None, []))
            continue
        jobs.append((i, [s for s in states[:i + 1] if s["status"] != "rejected"],
                     [{"tag": s["tag"], "reason": "rejected at review"} for s in states[:i + 1] if s["status"] == "rejected"]))
    return jobs


def main(argv):
    args, name = list(argv[1:]), None
    aggregate = "--no-aggregate" not in args
    args = [a for a in args if a != "--no-aggregate"]
    if "--name" in args:
        i = args.index("--name")
        if i + 1 >= len(args):
            print(__doc__)
            return 1
        name = args[i + 1]
        del args[i:i + 2]
    if len(args) != 2:
        print(__doc__)
        return 1
    argv = [argv[0], *args]
    tags = prep_bundle(argv[1], argv[2], name, aggregate)
    print(f"prepared {', '.join(tags)} into {argv[2]}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
