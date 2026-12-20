import { DisplayStyle3d, SpatialViewDefinition } from "@itwin/core-backend";
import { prepJson } from "./fixtures";
import { closeAll, ecsql, openBim } from "./imodelHelpers";

afterAll(() => closeAll());
const count = async (tag: string, cls: string) => (await ecsql(await openBim(tag), `SELECT COUNT(*) FROM ${cls}`))[0][0];

test("element counts", async () => {
  expect([await count("v001", "dtw.Asset"), await count("v002", "dtw.Asset")]).toEqual([8, 7]);
  for (const t of ["v001", "v002"]) {
    expect(await count(t, "dtw.DoseReading")).toBe(552);
    expect(await count(t, "dtw.Room")).toBe(4);
    expect(await count(t, "dtw.PhotoStation")).toBe(24);
    expect(await count(t, "dtw.DoorOpening")).toBe(3);
  }
  expect([await count("v001", "dtw.RemovedAssetGhost"), await count("v002", "dtw.RemovedAssetGhost")]).toEqual([0, 1]);
  expect([await count("v001", "dtw.SurveyDocument"), await count("v002", "dtw.SurveyDocument")]).toEqual([1, 3]);
  for (const t of ["v001", "v002"]) expect(await count(t, "dtw.LegacyRecord")).toBe(prepJson<unknown[]>(t, "records").length);
});

test("peak reading v002", async () => {
  const [row] = await ecsql(await openBim("v002"), "SELECT Value_uSvh, Uncertainty_uSvh_k1, NearestAssetCode FROM dtw.DoseReading ORDER BY Value_uSvh DESC LIMIT 1");
  expect(row[0]).toBe(1338.6);
  expect(row[1]).toBeCloseTo(67.92, 2);
  expect(row[2]).toBe("AS-PR-02-T002");
});

test("root subject, file properties, default view are offline-safe", async () => {
  const db = await openBim("v002");
  const root = db.elements.getRootSubject();
  expect(root.code.value).toBe("B12 Level G — snapshot v002");
  expect(root.description).toBe("Procedurally generated. Not real facility or radiation data.");
  expect(JSON.parse(db.queryFilePropertyString({ namespace: "DecomTwin", name: "plan_grid" })!).w).toBe(88);
  expect(db.queryFilePropertyBlob({ namespace: "DecomTwinBlob", name: "points" })!.byteLength % 16).toBe(0);
  const views = await ecsql(db, "SELECT ECInstanceId FROM bis.SpatialViewDefinition");
  expect(views.length).toBe(1);
  const view = db.elements.getElement<SpatialViewDefinition>(views[0][0]);
  expect(db.elements.getElement<DisplayStyle3d>(view.displayStyleId).settings.viewFlags.backgroundMap).toBe(false);
});

test("RefersTo links permits to the removed asset's ghost on v002", async () => {
  const rows = await ecsql(await openBim("v002"),
    "SELECT d.Number FROM dtw.SurveyDocument d JOIN dtw.RefersTo l ON l.SourceECInstanceId=d.ECInstanceId JOIN dtw.RemovedAssetGhost g ON g.ECInstanceId=l.TargetECInstanceId WHERE g.AssetCode='AS-CO-00-C001'");
  expect(rows.map((r) => r[0])).toContain("PTW-002-E124CEAB");
});

test("custom properties carry data", async () => {
  const [row] = await ecsql(await openBim("v002"), "SELECT MaxDoseNearby_uSvh, LegacyTags, TwinId FROM dtw.Asset WHERE UserLabel='AS-PR-02-T002'");
  expect(row[0]).toBe(1338.6);
  expect(row[2]).toBe("1fd3e6cc-cbe9-5720-9ec9-9db214ec25c7");
});

test("aggregate v002: its own .bim, built from the aggregate prep and labelled as an aggregate", async () => {
  const db = await openBim("v002_agg");
  expect(db.elements.getRootSubject().code.value).toBe("B12 Level G — aggregate through v002");
  expect(await count("v002_agg", "dtw.DoseReading")).toBe(prepJson<unknown[]>("v002_agg", "readings").length);
  expect(await count("v002_agg", "dtw.PhotoStation")).toBe(prepJson<unknown[]>("v002_agg", "photos").length);
  expect(await count("v002_agg", "dtw.Asset")).toBe(7);
  const meta = JSON.parse(db.queryFilePropertyString({ namespace: "DecomTwin", name: "meta" })!);
  expect(meta.aggregate.sources.map((s: { tag: string }) => s.tag)).toEqual(["v001", "v002"]);
  const traj = await ecsql(db, "SELECT UserLabel FROM dtw.OverlayShape WHERE Kind = 'trajectory' ORDER BY UserLabel");
  expect(traj.map((r) => r[0])).toEqual(["Robot trajectory", "Robot trajectory v001"]);
});
