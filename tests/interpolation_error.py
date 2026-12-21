#!/usr/bin/env python3
"""Interpolation error of the twin's dose field (report: Specimen Calculations, Interpolation Error).

Reproduces every row of the table:
  * leave one reading out, predict it from the rest (needs no ground truth, so it also runs on real data)
  * the same, readings above 10 uSv/h only
  * against the generator's true dose grid at 0.5 m (mean of its 0 m and 1 m levels), all grid points and
    those more than 1.5 m from any reading

The IDW matches the twin's (src/backend/prep/points.ts idw): 8 nearest readings in plan, weight 1/max(d^2, 0.01),
averaged in log10 space; ties for 8th place go to the earlier reading. Error factor f = 10^|log10(estimate / reference)|.

Ground truth is read here, in tests/, only: tools/check-honesty.sh keeps it out of the prep, builder and app (N7).

Usage: python3 tests/interpolation_error.py [path/to/example_1]   (default: $B12_EXAMPLES_DIR/example_1 or ../examples/example_1)
"""
import csv
import json
import os
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
DEFAULT = Path(os.environ.get("B12_EXAMPLES_DIR", HERE.parents[1] / "examples")) / "example_1"
EXTRAPOLATED_M = 1.5


def idw(qx, qy, rx, ry, rv, k=8):
    lv = np.log10(np.maximum(rv, 1e-3))
    out = np.empty(len(qx))
    for i, (x, y) in enumerate(zip(qx, qy)):
        d2 = (rx - x) ** 2 + (ry - y) ** 2
        idx = np.argsort(d2, kind="stable")[:k]
        w = 1.0 / np.maximum(d2[idx], 0.01)
        out[i] = 10 ** ((w * lv[idx]).sum() / w.sum())
    return out


def factor(est, ref):
    return 10 ** np.abs(np.log10(est / ref))


def row(label, tag, f):
    return f"| {label:<46} | {tag} | {len(f):>6} | {np.median(f):>13.2f} | {100 * np.mean(f <= 2):>18.0f}% |"


def main():
    bundle = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT
    print("| Test                                           | Survey | Points | Median factor | Within a factor of 2 |")
    print("|---|---|---|---|---|")
    for tag in ("v001", "v002"):
        rows = list(csv.DictReader(open(bundle / "snapshots" / tag / "dose_readings.csv")))
        rx = np.array([float(r["x"]) for r in rows])
        ry = np.array([float(r["y"]) for r in rows])
        rv = np.array([float(r["value_uSvh"]) for r in rows])

        loo = np.empty(len(rv))
        for i in range(len(rv)):
            m = np.arange(len(rv)) != i
            loo[i] = idw(rx[i:i + 1], ry[i:i + 1], rx[m], ry[m], rv[m])[0]
        f = factor(loo, rv)
        print(row("Leave one reading out", tag, f))
        print(row("  same, readings above 10 uSv/h only", tag, f[rv > 10]))

        gt = bundle / "ground_truth" / tag
        meta = json.load(open(gt / "dose_grid.json"))
        grid = np.load(gt / "dose_grid.npy")
        pts = []
        for room in meta["rooms"]:
            nx, ny, nz = room["shape"]
            ox, oy, _ = room["origin"]
            sx, sy, _ = room["spacing_m"]
            blk = grid[room["offset"]:room["offset"] + nx * ny * nz].reshape(nx, ny, nz)
            for i in range(nx):
                for j in range(ny):
                    pts.append((ox + i * sx, oy + j * sy, 0.5 * (blk[i, j, 0] + blk[i, j, 1])))   # 0.5 m = between 0 m and 1 m levels
        pts = np.array(pts)
        est = idw(pts[:, 0], pts[:, 1], rx, ry, rv)
        near = np.array([np.sqrt(((rx - x) ** 2 + (ry - y) ** 2).min()) for x, y in pts[:, :2]])
        f = factor(est, pts[:, 2])
        print(row("Against the generator's true dose, at 0.5 m", tag, f))
        print(row(f"  same, more than {EXTRAPOLATED_M} m from any reading", tag, f[near > EXTRAPOLATED_M]))


if __name__ == "__main__":
    main()
