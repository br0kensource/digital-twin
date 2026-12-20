import { ID_QUERIES, LINKED_ITEMS_SQL } from "../src/frontend/twin/lib/queries";
import { closeAll, ecsql, openBim } from "./imodelHelpers";

afterAll(() => closeAll());

test("LINKED_ITEMS_SQL finds the decontamination permit for RM-ST-01 on v002", async () => {
  const db = await openBim("v002");
  const [[room]] = await ecsql(db, "SELECT ECInstanceId FROM dtw.Room WHERE UserLabel='RM-ST-01'");
  const rows = await ecsql(db, LINKED_ITEMS_SQL, room);
  expect(rows.map((r) => r[2]).join(" ")).toMatch(/PTW-002-16A86289/);
  expect(rows.some((r) => r[1] === "record")).toBe(true);
});

test("LINKED_ITEMS_SQL reaches the removed asset's ghost", async () => {
  const db = await openBim("v002");
  const [[ghost]] = await ecsql(db, "SELECT ECInstanceId FROM dtw.RemovedAssetGhost");
  expect((await ecsql(db, LINKED_ITEMS_SQL, ghost)).map((r) => r[2])).toContain("PTW-002-E124CEAB");
});

test("ID_QUERIES cover every kind", async () => {
  const db = await openBim("v002");
  expect((await ecsql(db, ID_QUERIES.reading)).length).toBe(552);
  expect((await ecsql(db, ID_QUERIES.asset)).length).toBe(7);
  expect((await ecsql(db, ID_QUERIES.ghost)).length).toBe(1);
  expect((await ecsql(db, ID_QUERIES.photo)).length).toBe(24);
});
