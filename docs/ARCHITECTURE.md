# B12 snapshot twin — architecture

```mermaid
flowchart LR
  subgraph Bundle["Survey bundle (synthetic)"]
    S1["snapshots/v00N<br/>pointcloud.ply · dose_readings.csv<br/>registry · coverage · photos"]
    D["documents · diffs · dictionary"]
    A["snapshots/v00N/approvals.jsonl<br/>+ approvals.head"]
  end
  subgraph Prep["(A) Prep (TypeScript; Python reference)"]
    P["src/backend/prep<br/>IDW dose · door detection<br/>GA georeferencing · diff"]
  end
  subgraph Build["(B) iModel builder (Node, @itwin/core-backend)"]
    B["build-imodel.ts<br/>DecomTwin ECSchema<br/>elements + RefersTo + file properties"]
  end
  subgraph Snap["Immutable snapshots"]
    I1["B12_v001.bim"]
    I2["B12_v002.bim"]
  end
  subgraph App["(C) Electron desktop app (offline)"]
    BE["Backend: IModelHost + TwinHandler IPC<br/>offline guard"]
    FE["Frontend: iTwin viewer + AppUI widgets<br/>decorators · feature overrides · route tool"]
  end
  S1 --> P
  D --> P
  P -->|"prep/v00N/*.json · points.bin · photos"| B
  B --> I1
  B --> I2
  I1 --> BE
  I2 --> BE
  BE <-->|"IPC: snapshot list, file properties,<br/>approval log"| FE
  FE -->|"human sign-off"| BE
  BE -->|"append, hash-chained"| A
```

**Survey bundle.** Each robot survey produces a snapshot folder: LiDAR points, measured dose readings with k=1 uncertainty, swabs, air samples, photos, coverage, and a manifest bound by SHA-256. Legacy records, the GA drawing, permits and the v001→v002 diff sit beside the snapshots. Ground truth from the generator is never read by the twin.

**(A) Prep — rationalise and register.** The prep (`src/backend/prep/`, a TypeScript port of `prep_bundle.py`, which was forked from the MVP pipeline and is kept as the reference implementation) links everything through shared room and asset UUIDs. It interpolates the measured readings onto a 0.25 m plan grid (log-space IDW, recording distance to the nearest reading), detects door openings from gaps in the LiDAR wall points, and georeferences the legacy GA drawing onto the survey frame. It writes plain per-snapshot JSON plus a voxel-decimated point cloud. This is the "rationalise / register" step of the pipeline in §3.2. Because the prep and the builder are both TypeScript, the app runs them itself: **File → Open data folder…** builds a new data folder in a child process and switches the twin to it (cached per folder, rebuilt when the data or its approvals change).

**(B) Builder — one immutable snapshot per survey.** `build-imodel.ts` creates a fresh `SnapshotDb` for every snapshot. It imports the `DecomTwin` ECSchema, then inserts rooms, assets, dose readings, lab samples, photo stations, door openings, overlays, legacy records and documents as typed elements. `dtw:RefersTo` relationships link records and permits to the objects they describe. Every prep file is stored inside the `.bim` as file properties, which keeps each snapshot self-contained. The file is closed and never written again. A new survey means a new `.bim`. This is the refreshable snapshot of §3.6.

**(C) Desktop app — inspect, decide, sign off.** The Electron backend opens the `.bim` files read-only and serves their stored data and the approval log over IPC. It blocks any network request, which supports the on-premises / air-gapped stance of §3.6.3. The frontend uses the standard iTwin viewer (model/category tree, property grid, measure and section tools) plus twin widgets:
- an Inspector (measured dose, coverage, legacy IDs, linked records via ECSQL, provenance)
- layer toggles for the six report layers, with dose colouring, the IDW field, hotspots, the point cloud and the change overlay
- a dose-aware route planner
- an Unknowns view (coverage gaps, next survey, legacy reconciliation)
- a Review view

Unapproved snapshots carry a banner, and their plans are labelled "for review only".

**Approval log — human in the loop.** Sign-off needs a named reviewer and a four-item checklist. The decision is appended to `approvals.jsonl` beside the snapshot, never inside the immutable `.bim`. The line is byte-compatible with the bundle's own format, chained to the previous entry's SHA-256 and bound to the snapshot manifest. Every planning decision therefore traces back to approved data and a named person, and anyone can re-verify the chain independently with `tools/verify_approvals.py`.
