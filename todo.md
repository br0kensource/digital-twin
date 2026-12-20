# B12 twin — next steps

Ordered roughly by value for the demo and the report. M1–M5 of `../build-brief.md` are done; everything here is follow-up.

## Next up

- [ ] **Photo viewer (visual / gamma / thermal)** — brief M6.
  - Open from a photo-station camera wedge in the view, or from an Inspector thumbnail.
  - Full-size image with **Visual / Gamma / Thermal** tabs (all three are already stored in each `.bim` as `photo:<id>:rgb|gamma|thermal` blobs) and ◀ ▶ to step through the snapshot's 24 stations.
  - Side panel: room, assets in view (clickable → select + zoom), interpolated dose at the camera position, camera pose (x, y, z, yaw, HFOV), snapshot.
  - Note: "visual, gamma-camera and thermal frames share the same pose, so hotspots can be located on equipment without a person entering".
  - Tests: e2e opens the viewer from a station, switches all three tabs, steps ◀ ▶.

## Brief extras not yet built

- [ ] **GA drawing widget** (M6): show the legacy GA SVG in a widget, alongside the existing georeferenced overlay.
- [ ] **Fly to hotspot** (M6): a button per hotspot that zooms the view to it.
- [ ] **Point cloud as a 3D Tiles reality model** (M3 option 2): write a `.pnts` tileset in prep (5 cm and 15 cm LODs, dose and geometry colour variants) and attach it as a `ContextRealityModel`. Prove it lines up with the room boxes within 2 cm before replacing the current decorator.
- [ ] **Interpolation-error report** (optional, brief rule 2): an automated test only, comparing the IDW dose field with `ground_truth/` and reporting the error. Ground truth must never reach the app or builder.

## Small fixes from the final review

- [ ] Review widget: after a failed approve/reject, reload the log and refresh the snapshot pills (they stay stale until you switch snapshots).
- [ ] Review widget: show the "Sign-off unavailable: <reason>" card when the status is `unknown` (bundle missing or chain broken), not only in the top banner.
- [ ] Remove the dead template menu items File > Open and View > Getting started, or wire Open to the snapshot list.
- [ ] Offline guard wording: the README says the main process cancels "any request", but it only covers the window's session. The backend is covered by the `unshare -rn` test runs. Also consider blocking `shell.openExternal` links.
- [ ] Disable Approve with a clear message when `approvals.jsonl` itself is read-only (currently a raw EACCES error after clicking).

## Nice to have

- [ ] On-screen **+ / −** zoom buttons, for trackpads without a scroll wheel. Wheel zoom, Fit View, Window Area and the view cube already work.
- [ ] Clicking inside a room selects the asset or reading under the cursor. Consider a "select room" button in the Inspector, or a double-click to select the enclosing room.
- [ ] Hide the en-GB locale 404s by limiting the app's languages to `en`.

## Beyond the brief (carried over from the MVP)

- [ ] Local LLM Q&A over records and permits, with citations. Offline (RAG/MCP), alongside the rule-based findings rather than replacing them.
- [ ] Multi-level facilities.
- [ ] VR walkthrough export.
- [ ] A graph database for the ID register (e.g. Neo4j).
- [ ] Dose source-term estimation.
