# B12 Snapshot Digital Twin on iTwin.js

Group A · ENGM001 MDDP · *Can Robotics and Digital Twins Transform Nuclear Decommissioning?*

This is a desktop rebuild of the browser MVP (`../twin-mvp`) on **iTwin.js 5.15** (Bentley's open-source digital-twin stack) running in **Electron**. It gives the twin real iModels: elements with a custom ECSchema, ECSQL queries, a property grid, a model/category tree, measure and section tools.

> **SYNTHETIC DATA.** Everything comes from the `synth-facility` generator: *"Procedurally generated. Not real facility or radiation data."* Do not use it for any safety case, characterisation or ALARA decision.

## The refreshable snapshot, literally

Each robot survey becomes **one immutable `SnapshotDb` file**: `imodels/B12_v001.bim` and `imodels/B12_v002.bim`. This is the report's *refreshable snapshot* (Inception Report §3.2, §3.6):

- **Survey → register:** `prep/prep_bundle.py` rationalises the bundle and links everything through the shared room and asset UUIDs.
- **Update layers:** `tools/build-imodel.ts` writes a new `.bim` from scratch. A snapshot is never patched in place.
- **Approve:** a person signs off in the Review widget. The decision is appended to `<data folder>/snapshots/<v>/approvals.jsonl`, which sits **beside** the snapshot and is never inside it. The log is hash-chained and bound to the manifest SHA-256.
- **Keep history:** older `.bim` files stay as they are. The app switches between them and shows the v001 → v002 diff.

## Run it

Needs Node 22+ (tested on Node 26.13 / npm 12.2), Python 3 with numpy, and a Linux, Windows or macOS desktop.

```bash
cd b12-twin
npm install
# npm 12 blocks dependency install scripts: approve the iTwin native addon, Electron and esbuild once
npm install-scripts approve @bentley/imodeljs-native electron esbuild
npm rebuild @bentley/imodeljs-native electron esbuild

npm run twin:build                         # ../examples/example_1 → prep/v00N/ → imodels/B12_v00N.bim (≈30 s)
npm run build && npm run electron          # start the desktop app (opens the latest snapshot)
```

### Any other data folder

The twin takes any data folder in the `synth-facility` format (`dataset.json`, `registry/`, `snapshots/vNNN/`, `diffs/`, `documents/`). One script resets, builds and starts it:

```bash
bash tools/run-twin.sh ../examples/example_2                 # path is relative to where you run it
bash tools/run-twin.sh ../examples/example_2 --snapshot v003 --name "Lab block"
bash tools/run-twin.sh ../examples/example_2 --aggregate     # open in the Aggregate view
npm run twin:run -- ../examples/example_2                     # same thing (path relative to b12-twin/)
```

Each run deletes and rebuilds `out/<folder name>/` (prep + `.bim` files), rebuilds the app only if the source changed since the last build, then starts the app on that data with `B12_BUNDLE_DIR` / `B12_IMODELS_DIR` set. `--no-run` builds without starting the app and `--rebuild-app` forces an app build. The data folder is only read, except that approvals you make in the app are appended to `<data folder>/snapshots/<v>/approvals.jsonl`. The script never resets those: use `tools/approvals-backup.sh` / `approvals-reset.sh`.

The facility name in the title bar, Inspector and iModel names comes from `--name`. It defaults to the folder name, or `B12` for `examples/example_1`. The level comes from `registry/levels.csv`, or else the rooms' level index (0 = G).

| Command | What it does |
|---|---|
| `npm run twin:build -- [--bundle <dir>] [--out <dir>] [--name <facility>]` | One command from the bundle: clears old snapshot outputs, runs the Python prep, then the iModel builder. `--out` writes `<dir>/prep` and `<dir>/imodels` instead of `prep/` and `imodels/` |
| `bash tools/run-twin.sh <data folder>` | Reset, build and run the twin on any data folder (see above) |
| `npm run prep` / `npm run build:imodels -- --prep prep --out imodels` | The two stages separately |
| `npm start` | Dev mode (Vite dev server + Electron + DevTools) |
| `B12_SNAPSHOT=v001 npm run electron` | Open a specific snapshot first |
| `B12_BUNDLE_DIR=… B12_IMODELS_DIR=…` | Override where approvals and `.bim` files are read from (defaults `../examples/example_1`, `./imodels`) |
| `npm test` · `npm run test:py` · `npm run test:e2e` | vitest (algorithms + ECSQL against the `.bim`) · Python prep tests · Electron end-to-end tests |
| `bash tools/acceptance.sh` | Brief §6 acceptance checks (e2e run inside a no-network namespace) |
| `bash tools/approvals-backup.sh` / `approvals-reset.sh` | Back up and restore the bundle's approval logs around a real approval |
| `python3 tools/verify_approvals.py ../examples/example_1/snapshots/v002` | Independent Python check of an approval hash chain |

**Fully offline.** The app never signs in. It has no iModelHub access, no reality data and no background map, and performance telemetry is off. The Electron main process cancels and records any request that is not to localhost. The acceptance run executes all end-to-end tests inside `unshare -rn` (a network namespace with only loopback) and asserts that nothing was blocked.

## What it shows (mapped to report Table 8)

| Twin layer | In the app | iTwin.js mechanism |
|---|---|---|
| **Geometry** | ~125k-point voxel-decimated LiDAR cloud (colour by dose, geometry or room; section-cut height), rooms (floor outline + translucent volume), door openings detected from LiDAR wall gaps | `Decorator` (Scene point strings, 24 colour bins, cached `RenderGraphicOwner`); `dtw:Room`, `dtw:DoorOpening` elements |
| **Dose** | 552 measured readings as spheres coloured on the MVP log ramp, assets coloured by max nearby dose, IDW dose field faded where > 1.5 m from a reading, pickable hotspot markers with tooltips, swabs and air samples | `dtw:DoseReading` elements + `FeatureOverrideProvider`; dose field and hotspots as decorators |
| **Assets & rooms** | Twin UUIDs as `TwinId` and `FederationGuid`, data-dictionary term (NDA DD slot kept), legacy tags with confidence, photo stations | `dtw:Asset` / `dtw:Room` / `dtw:PhotoStation`; property grid shows every `dtw:` property |
| **Records** | Historical records and permits linked to rooms/assets; GA drawing georeferenced as an overlay | `dtw:LegacyRecord`, `dtw:SurveyDocument`, `dtw:RefersTo` relationships queried with ECSQL; `dtw:OverlayShape` |
| **Coverage & unknowns** | Coverage per room/asset, blind spots, coverage map, trajectory, next-survey list, 8 legacy-reconciliation findings on v002 | Unknowns widget; `OverlayShape` elements |
| **Version & provenance** | Snapshot switcher with approval pills (scrolls sideways when there are many), unapproved banner, changes vs the previous survey drawn over everything with a plain-language summary (v001→v002: removed asset, decontamination, 51/753 significant dose cells, changed voxels), Snapshot / Aggregate view, data age map, instruments and calibration, hash-chained approval log | Review widget, changes decorator (world overlay), `dtw:RemovedAssetGhost`, one `B12_<tag>_agg.bim` per snapshot |

### Aggregate view

Each survey's `.bim` holds only that survey's data. Where surveys cover a few rooms each (example_2), one snapshot shows only part of the facility. The **Snapshot / Aggregate** toggle in the top bar switches to a combined twin of every survey up to the selected one:

- **Latest survey wins in each area.** Readings are not simply added together, because that would keep showing an area as hot after it was decontaminated. For each 0.25 m plan cell, dose readings come from the most recent survey with a reading within 1.5 m, and LiDAR points from the most recent survey that saw the cell. Swabs and photos are kept unless a later survey sampled within 1 m; air samplers show their latest sample. The registry (rooms, assets, removed assets), records, documents and the diff come from the selected survey. Earlier robot paths are added to the trajectory layer.
- **Data age.** *Layers → Data age* colours each area by the survey its dose data comes from (dark = older), so stale areas are visible. Every reading's Inspector card names its survey.
- **Approval.** An aggregate has no approval of its own. It counts as approved only when every survey it still draws on is approved *now*. Otherwise the banner lists the pending surveys and the route planner says FOR REVIEW ONLY. Rejected surveys are left out when it is built. A survey rejected after the build makes the aggregate "unknown" until it is rebuilt. Sign-off in the Review widget always applies to the single survey.
- **Coverage.** Per-survey *surface* coverage can't be combined honestly, so an aggregate reports *floor seen by any survey* and blind spots (floor never seen by any survey) instead.
- **Built, not merged at runtime.** `prep_bundle.py` writes `prep/<tag>_agg/` for every snapshot after the first, and the builder turns it into `imodels/B12_<tag>_agg.bim`. Every widget, ECSQL query and pick works on it unchanged. This roughly doubles build time (example_2: about 85 s instead of 30 s). `--no-aggregate` on `prep_bundle.py` skips it.

### Decision support
- **Route planner** (Route widget + `B12.PickRoute` tool). This is an exact port of the MVP's 8-connected Dijkstra with no corner cutting, comparing the *shortest* and the *lowest-dose* path over the measured dose field. The MVP regression case on v002, entrance (0.6, 12.2) → cabinet C003: the lowest-dose route **cuts transit dose by 69% for 6.7 m of extra walking**. The **Demo** button works on any data: it routes from the robot's entry point to the asset next to the highest reading at least 5 m away. Results on an unapproved snapshot are labelled **FOR REVIEW ONLY**.
- **Review and sign-off** (Review widget). Approve stays disabled until a reviewer is named and all four checklist items are ticked. Each decision is appended byte-compatibly with the bundle's Python format. The app reproduces v001's `approvals.head` (`f6b7653f…4015`) exactly.
- **Inspector.** For any room, asset or reading it shows max/median measured dose, coverage bars, legacy IDs with a duplicate flag, linked records and permits (ECSQL over `dtw:RefersTo`), photo thumbnails and provenance (instrument, calibration certificate, snapshot, approval status).

## Design decisions worth defending

- **Measured dose only.** The PLY's ground-truth dose column is never read: the PLY reader keeps only x, y, z, class, room and asset, and `tools/check-honesty.sh` greps for it. Every dose value comes from `dose_readings.csv` via IDW. The `ground_truth/` folder is never read either.
- **Each `.bim` is self-contained.** All prep JSON (plan grid, IDW dose grid, coverage, diff, metadata…) is stored verbatim as iModel file properties (namespace `DecomTwin`), and the point cloud and photos are stored as blobs (`DecomTwinBlob`). A `.bim` copied to another machine still opens and shows everything. Only approvals need the bundle.
- **Immutable snapshots, mutable approvals.** The `.bim` files are never reopened for writing. Approval state lives beside the snapshot in the bundle, exactly as the report describes.
- **Schema additions beyond the brief:**
  - `dtw:DoorOpening`, `dtw:OverlayShape` (GA, blind spots, trajectory) and `dtw:RemovedAssetGhost`. The ghost keeps `dtw.Asset` at 8 → 7 while the permit for the removed cable tray AS-CO-00-C001 still resolves through `dtw:RefersTo`.
  - `dtw:DoseReading.NearestAssetCode/RoomCode` and `dtw:AirSample.SampleId`.
  - There is no "Hotspots" category, because hotspots are decorations.
- **Rooms do not block picking.** The translucent room volume is drawn on its own sub-category, which a feature override marks `nonLocatable`. It is left out of the pick buffer, so hovering and clicking reach the assets and readings inside (rooms are picked by their floor outline or the tree).
- **Official template, stripped.** The app started from `itwin/viewer/packages/templates/desktop`. The hub routes, sign-in, the Download menu and the briefcase-merge UI were removed. The client ID is empty, and offline IPC stubs answer the renderer's auth requests.
- **Pinned versions.** Every dependency in `package.json` is an exact version: iTwin core 5.15.1, Electron 41.10.7, desktop-viewer-react 5.1.1, and so on.

## Acceptance results (build brief §6)

| # | Check | Result |
|---|---|---|
| 1 | `prep_bundle.py` and `build-imodel.ts` run clean; both `.bim` files open with no network | PASS — e2e suite runs inside `unshare -rn`; offline guard records 0 blocked requests |
| 2 | `dtw.Asset` 8 / 7, `dtw.DoseReading` 552 / 552, `dtw.Room` 4 / 4 | PASS — `tests/imodel.test.ts` |
| 3 | Peak v002 reading 1338.6 µSv/h next to AS-PR-02-T002, ±67.9 µSv/h (k=1) shown on click | PASS — `tests/imodel.test.ts`, `tests/e2e/inspector.e2e.mjs` |
| 4 | Point cloud lines up with room boxes | PASS — ≥98% of room-tagged points inside their room box ±0.35 m (`tests/points.test.ts`); screenshots `docs/screenshots/m3-points-top.png`, `m3-points-oblique.png` |
| 5 | Route regression (≈69%, ≈7 m) and 8 unknowns findings | PASS — 68.97% / 6.68 m (`tests/route.test.ts`, `route.e2e`); 8 findings incl. duplicate V-2110 and V-2103 0.92 m off (`tests/unknowns.test.ts`, `unknowns.e2e`) |
| 6 | Approval round-trip: approve v002 in the app, Python recomputes the chain = `approvals.head` | PASS — on a temp copy in `review.e2e`, and once on the real bundle (backup → approve in app → `verify_approvals.py` OK, head `1079e9ba…d77` = recomputed → `approvals-reset.sh` restored the original) |
| 7 | `dose_true` / `ground_truth` never read by app or builder | PASS — `tools/check-honesty.sh` |
| 8 | Screenshots per milestone | `docs/screenshots/m0…m5-*.png` |

## Limitations and not done
- **IDW limitations.** IDW is an interpolation, not a transport model. There is no shielding, body or source-term model. The route planner uses ambient dose rate at 0.5 m detector height, and the widget says so.
- **Not built** (outside the agreed M1–M5 scope):
  - M3 option 2 (`.pnts` 3D Tiles + reality model)
  - M6 extras (photo viewer modal, GA SVG widget, fly-to-hotspot)
  - the optional ground-truth interpolation-error test
- **Single level.** Prep does not yet read `registry/levels.csv` geometry, `openings.csv`, `portals.csv`, per-snapshot `route.json` or `spectra/` (present in example_2). Multi-level facilities and local LLM Q&A over records are next steps carried over from the MVP.
- **Saved layout.** AppUI remembers panel layout per user profile. Delete the Electron user-data folder to reset it.

## Files

```
prep/prep_bundle.py            bundle → prep/<v>/ (JSON, points.bin, photos)      prep/test_prep.py
schemas/DecomTwin.ecschema.xml custom ECSchema (dtw)
tools/build-imodel.ts          prep/<v>/ → imodels/B12_<v>.bim (tools/imodel/*)   tools/twin-build.mjs
src/backend/                   Electron main, TwinHandler IPC, approvals, offline guard
src/frontend/twin/             TwinRoute shell, TwinStore, decorators/, tools/, widgets/, lib/ (pure algorithms)
tests/                         vitest unit + ECSQL tests, tests/e2e Electron tests
docs/ARCHITECTURE.md           diagram + one paragraph per layer (for report §3.2/§3.6)
```
