/* Layer toggles grouped by the six twin layers of the Inception Report (Table 8). */

export type LayerKey =
  | "pointCloud" | "doors" | "doseColours" | "doseField" | "readings" | "hotspots" | "swabs" | "air"
  | "rooms" | "assets" | "photos" | "gaOverlay" | "blindSpots" | "trajectory" | "coverageMap" | "changes" | "dataAge";

export type ReportLayer = "Geometry" | "Dose" | "Assets & rooms" | "Records" | "Coverage & unknowns" | "Version & provenance";

export type LayerTarget = { category: string } | { decorator: string } | { overrides: true };

export interface LayerItem { key: LayerKey; label: string; color: string; target: LayerTarget }

export const LAYER_GROUPS: { layer: ReportLayer; sub: string; items: LayerItem[] }[] = [
  { layer: "Geometry", sub: "LiDAR, robot-mounted", items: [
    { key: "pointCloud", label: "Point cloud (voxel-decimated)", color: "#8a97a8", target: { decorator: "pointCloud" } },
    { key: "doors", label: "Door openings (inferred)", color: "#94a3b8", target: { category: "Doors" } },
  ] },
  { layer: "Dose", sub: "calibrated DRM on robot", items: [
    { key: "doseColours", label: "Colour readings & assets by dose", color: "#f69240", target: { overrides: true } },
    { key: "doseField", label: "Interpolated dose field", color: "#f0c850", target: { decorator: "doseField" } },
    { key: "readings", label: "Individual readings", color: "#f69240", target: { category: "Dose readings" } },
    { key: "hotspots", label: "Hotspot markers", color: "#ff3c8c", target: { decorator: "hotspots" } },
    { key: "swabs", label: "Swabs (lab)", color: "#c084fc", target: { category: "Swabs" } },
    { key: "air", label: "Air samplers", color: "#38bdf8", target: { category: "Air samples" } },
  ] },
  { layer: "Assets & rooms", sub: "twin register", items: [
    { key: "rooms", label: "Rooms", color: "#5b8bd6", target: { category: "Rooms" } },
    { key: "assets", label: "Assets", color: "#2dd4bf", target: { category: "Assets" } },
    { key: "photos", label: "Photo stations", color: "#d8e0ea", target: { category: "Photo stations" } },
  ] },
  { layer: "Records", sub: "legacy, via pipeline", items: [
    { key: "gaOverlay", label: "Legacy GA drawing overlay", color: "#f5b041", target: { category: "GA overlay" } },
  ] },
  { layer: "Coverage & unknowns", sub: "survey logs", items: [
    { key: "blindSpots", label: "Blind spots", color: "#f2545b", target: { category: "Blind spots" } },
    { key: "trajectory", label: "Robot trajectory", color: "#38bdf8", target: { category: "Trajectory" } },
    { key: "coverageMap", label: "Coverage map (replaces dose field)", color: "#2b6f5f", target: { decorator: "coverageMap" } },
  ] },
  { layer: "Version & provenance", sub: "snapshot diff", items: [
    { key: "changes", label: "Changes vs previous snapshot", color: "#c084fc", target: { decorator: "changes" } },
    { key: "dataAge", label: "Data age (aggregate; replaces dose field)", color: "#6da7ec", target: { decorator: "dataAge" } },
  ] },
];

const OFF: LayerKey[] = ["gaOverlay", "trajectory", "coverageMap", "changes", "air", "dataAge"];
export const DEFAULT_LAYERS = Object.fromEntries(
  LAYER_GROUPS.flatMap((g) => g.items).map((i) => [i.key, !OFF.includes(i.key)]),
) as Record<LayerKey, boolean>;

/** Categories that follow a layer besides its own target (removed-asset ghosts belong to "changes"). */
export const EXTRA_CATEGORIES: Partial<Record<LayerKey, string[]>> = { changes: ["Removed assets"] };
