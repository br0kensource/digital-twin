"""Tests for prep_bundle.py. Run: python3 -m unittest discover -s prep -v"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
BUNDLE = HERE.parents[1] / "examples" / "example_1"

import numpy as np  # noqa: E402

from prep_bundle import AGG_DOSE_RADIUS_M, aggregate_jobs, blind_spot_features, cell_index, latest_by_location, prep_bundle  # noqa: E402

EXAMPLE_2 = HERE.parents[1] / "examples" / "example_2"


def check_latest_wins(test, out, agg_tag):
    """Every reading in an aggregate comes from the latest survey covering its cell; every dropped one is covered later."""
    agg = json.loads((out / agg_tag / "readings.json").read_text())
    plan = json.loads((out / agg_tag / "plan_grid.json").read_text())
    tags = [s["tag"] for s in json.loads((out / agg_tag / "meta.json").read_text())["aggregate"]["sources"]]
    near = {t: np.asarray(json.loads((out / t / "plan_grid.json").read_text())["near_m"]) for t in tags}
    kept = {r["id"] for r in agg}
    test.assertEqual(len(kept), len(agg), "reading ids must be unique")
    for i, t in enumerate(tags):
        rs = json.loads((out / t / "readings.json").read_text())
        if not rs:
            continue
        cells = cell_index(plan, [r["x"] for r in rs], [r["y"] for r in rs])
        covered_later = np.zeros(len(rs), dtype=bool)
        for later in tags[i + 1:]:
            covered_later |= near[later][cells] <= AGG_DOSE_RADIUS_M
        for r, later in zip(rs, covered_later):
            test.assertEqual(r["id"] in kept, not later, f"{t} reading {r['id']} at ({r['x']}, {r['y']})")
    test.assertTrue(all(r["src"] in tags for r in agg))


class PrepTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls._tmp.name)
        cls.tags = prep_bundle(BUNDLE, cls.out, "B12")

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def j(self, tag, name):
        return json.loads((self.out / tag / f"{name}.json").read_text())

    def test_tags(self):
        self.assertEqual(self.tags, ["v001", "v002"])

    def test_facility_label(self):
        for tag in ("v001", "v002"):
            self.assertEqual(self.j(tag, "meta")["facility"], {"name": "B12", "level": "G"})

    def test_facility_name_defaults_to_folder(self):
        with tempfile.TemporaryDirectory() as d:
            prep_bundle(BUNDLE, d)
            self.assertEqual(json.loads((Path(d) / "v001" / "meta.json").read_text())["facility"]["name"], "example_1")

    def test_counts(self):
        for tag, active in (("v001", 8), ("v002", 7)):
            a = self.j(tag, "assets")
            self.assertEqual(len(a), 8)
            self.assertEqual(sum(x["active"] for x in a), active)
            self.assertEqual(len(self.j(tag, "readings")), 552)
            self.assertEqual(len(self.j(tag, "rooms")), 4)

    def test_peak_v002(self):
        top = max(self.j("v002", "readings"), key=lambda r: r["v"])
        self.assertEqual(top["v"], 1338.6)
        self.assertAlmostEqual(top["u"], 67.92, places=2)
        self.assertEqual(top["asset_code"], "AS-PR-02-T002")
        t002 = next(a for a in self.j("v002", "assets") if a["code"] == "AS-PR-02-T002")
        self.assertEqual(t002["max_dose_nearby"], 1338.6)

    def test_plan_grid(self):
        g = self.j("v002", "plan_grid")
        self.assertEqual((g["w"], g["h"], g["cell"]), (88, 85, 0.25))
        self.assertEqual(len(g["dose"]), 7480)
        self.assertEqual(len(g["doors"]), 3)
        self.assertEqual(sum(1 for w in g["walk"] if w), 3292)

    def test_legacy_and_ga(self):
        tags = " | ".join(a["legacy_tags"] for a in self.j("v002", "assets"))
        self.assertIn("V-2110 (unverified)", tags)
        ga = next(d for d in self.j("v002", "documents") if d["kind"] == "ga")["georef"]["items"]
        item = next(i for i in ga if i["label"] == "V-2103")
        self.assertAlmostEqual(item["offset_m"], 0.923, places=3)
        holder = next(a for a in self.j("v002", "assets") if a["asset_id"] == item["object_id"])
        self.assertAlmostEqual(holder["ga_offset_m"], 0.923, places=3)

    def test_documents_by_version(self):
        self.assertEqual(len(self.j("v001", "documents")), 1)
        self.assertEqual(len(self.j("v002", "documents")), 3)

    def test_diff(self):
        self.assertIsNone(self.j("v001", "diff"))
        d = self.j("v002", "diff")
        self.assertEqual((d["dose"]["significant"], d["dose"]["cells_compared"]), (51, 753))
        self.assertEqual(d["assets"]["removed"], ["cc7b0b40-5071-52e6-ac39-4e972229a27d"])

    def test_points_bin(self):
        b = (self.out / "v002/points.bin").read_bytes()
        self.assertEqual(len(b) % 16, 0)
        self.assertTrue(100_000 < len(b) // 16 < 160_000)

    def test_photos_and_approvals(self):
        ph = self.j("v002", "photos")
        self.assertEqual(len(ph), 24)
        for p in ph:
            for k in ("rgb", "gamma", "thermal"):
                self.assertTrue((self.out / "v002" / p[k]).exists(), p[k])
        for tag in ("v001", "v002"):
            self.assertEqual((self.out / tag / "approvals.jsonl").read_bytes(),
                             (BUNDLE / "snapshots" / tag / "approvals.jsonl").read_bytes())

    def test_meta(self):
        m = self.j("v002", "meta")
        self.assertEqual((m["tag"], m["version"]), ("v002", 2))
        self.assertEqual(m["synthetic_notice"], "Procedurally generated. Not real facility or radiation data.")
        self.assertNotIn("files", m["metadata"])
        self.assertEqual(len(m["changes"]), 2)

    def test_aggregate_v002(self):
        self.assertTrue((self.out / "v002_agg" / "points.bin").exists())
        self.assertFalse((self.out / "v001_agg").exists(), "the first snapshot has nothing to aggregate")
        m = self.j("v002_agg", "meta")
        self.assertEqual(m["tag"], "v002")
        self.assertEqual([s["tag"] for s in m["aggregate"]["sources"]], ["v001", "v002"])
        self.assertEqual(m["aggregate"]["excluded"], [])
        cs = self.j("v002_agg", "coverage")["summary"]
        self.assertIsNone(cs["surface_seen_pct"])
        self.assertGreater(cs["floor_seen_pct"], 90)
        # v002 resurveyed everything, so the aggregate's dose comes from v002 and matches its blind-spot area
        self.assertEqual(sum(r["src"] == "v002" for r in self.j("v002_agg", "readings")), 552)
        self.assertAlmostEqual(cs["blind_spot_area_m2"], self.j("v002", "coverage")["summary"]["blind_spot_area_m2"], places=3)
        check_latest_wins(self, self.out, "v002_agg")

    def test_aggregate_keeps_latest_registry_and_diff(self):
        self.assertEqual([a["asset_id"] for a in self.j("v002_agg", "assets")], [a["asset_id"] for a in self.j("v002", "assets")])
        self.assertEqual(sum(a["active"] for a in self.j("v002_agg", "assets")), 7)
        self.assertEqual(self.j("v002_agg", "diff"), self.j("v002", "diff"))
        self.assertEqual([h["tag"] for h in self.j("v002_agg", "trajectory")["history"]], ["v001"])

    def test_honesty(self):
        src = (HERE / "prep_bundle.py").read_text()
        self.assertNotIn("dose" + "_true", src)
        self.assertNotIn("ground" + "_truth", src)


class AggregateUnitTest(unittest.TestCase):
    def test_latest_by_location(self):
        groups = [[{"x": 0, "y": 0, "n": "old-near"}, {"x": 5, "y": 5, "n": "old-far"}], [{"x": 0.5, "y": 0, "n": "new"}]]
        self.assertEqual([it["n"] for _, it in latest_by_location(groups, 1.0)], ["old-far", "new"])

    def test_blind_spot_rectangles(self):
        plan = {"origin": [0, 0], "cell": 1.0, "w": 4, "h": 2}
        codes = np.array([[2, 2, 1, 2], [1, 1, 1, 0]])
        fc, area = blind_spot_features(codes, [{"room_id": "R", "x_min": 0, "y_min": 0, "x_max": 3, "y_max": 2}], plan)
        self.assertEqual(area, 2.0)   # the code-2 cell at x=3 lies outside the room
        rects = fc["features"][0]["geometry"]["coordinates"]
        self.assertEqual(rects, [[[[0, 0], [2, 0], [2, 1], [0, 1], [0, 0]]]])

    def test_aggregate_jobs_leave_out_rejected(self):
        st = [{"tag": t, "status": s} for t, s in (("v001", "approved"), ("v002", "rejected"), ("v003", "pending_review"))]
        jobs = aggregate_jobs(st)
        self.assertEqual(jobs[0], (1, None, []))
        i, use, excluded = jobs[1]
        self.assertEqual((i, [s["tag"] for s in use], excluded), (2, ["v001", "v003"], [{"tag": "v002", "reason": "rejected at review"}]))


@unittest.skipUnless((EXAMPLE_2 / "dataset.json").exists(), "examples/example_2 not present")
class AggregateExample2Test(unittest.TestCase):
    """Partial surveys: each snapshot covers a few rooms, so the aggregate must build up."""

    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls._tmp.name)
        cls.tags = prep_bundle(EXAMPLE_2, cls.out, "example_2")

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def j(self, tag, name):
        return json.loads((self.out / tag / f"{name}.json").read_text())

    def test_one_aggregate_per_later_snapshot(self):
        self.assertEqual(sorted(p.name for p in self.out.glob("*_agg")), [f"{t}_agg" for t in self.tags[1:]])

    def test_latest_wins(self):
        for tag in ("v002_agg", "v009_agg", "v016_agg"):
            check_latest_wins(self, self.out, tag)

    def test_builds_up(self):
        surveyed = [self.j(f"{t}_agg", "coverage")["summary"]["rooms_surveyed"] for t in self.tags[1:]]
        self.assertEqual(surveyed, sorted(surveyed))
        last = self.j("v016_agg", "coverage")["summary"]
        self.assertEqual(last["rooms_surveyed"], 17)
        self.assertLess(last["blind_spot_area_m2"], self.j("v016", "coverage")["summary"]["blind_spot_area_m2"])
        self.assertGreater(len(self.j("v016_agg", "readings")), len(self.j("v016", "readings")))

    def test_samples(self):
        photos = self.j("v016_agg", "photos")
        self.assertEqual(len({p["id"] for p in photos}), len(photos))
        for p in photos:
            self.assertTrue((self.out / "v016_agg" / p["rgb"]).exists())
        air = self.j("v016_agg", "air")
        self.assertEqual(sorted({a["sampler"] for a in air}), sorted({a["sampler"] for a in self.j("v016", "air")}))
        self.assertTrue(all(a["src"] == "v016" for a in air))

    def test_owner_grid(self):
        plan = self.j("v016_agg", "plan_grid")
        self.assertEqual(len(plan["owner"]), plan["w"] * plan["h"])
        self.assertTrue(set(plan["owner"]) <= {0, *range(1, 17)})


if __name__ == "__main__":
    unittest.main()
