import json,sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from publication_policy import project_snapshot, project_economic, project_shared, write_projection
DATA=Path(__file__).resolve().parents[1]/"data"
class PublicationPolicy(unittest.TestCase):
    def test_snapshot(self):
        d=json.loads((DATA/"energy.json").read_text())
        approved=project_snapshot(d)
        self.assertTrue(approved["europe"])
        for k in ("market","fuel","france","commodities","news"):self.assertFalse(approved[k],k)
    def test_grid_statnett_known_fields_only(self):
        from publication_policy import project_grid
        g={"mix":{"hydro":31000,"wind":5200.4,"thermal":900,"nuclear":7000,"other":10,"consumption":43000,"secret":5},
           "byCountry":{"NO":{"hydro":20000,"x":1},"no":{"hydro":1}},"generation":44110,"renewableShare":82.1,
           "flows":[{"from":"NO2","to":"DE_LU","mw":1400},{"from":"<b>","to":"SE3","mw":10},{"from":"NO1","to":"SE3","mw":-5}],
           "source":"Statnett driftsdata","sourceUrl":"https://driftsdata.statnett.no/","checkedAt":"2026-12-06T15:00:00+00:00","raw":"x"}
        p=project_grid(g)
        self.assertEqual(set(p["mix"]),{"hydro","wind","thermal","nuclear","other","consumption"})
        self.assertEqual(p["mix"]["wind"],5200)
        self.assertEqual(p["byCountry"],{"NO":{"hydro":20000}})
        self.assertEqual(p["flows"],[{"from":"NO2","to":"DE_LU","mw":1400}])
        self.assertNotIn("raw",p)
        self.assertNotIn("stale",p)
        self.assertTrue(project_grid({**g,"stale":True})["stale"])
        for bad in ({**g,"sourceUrl":"https://example.com/"},{**g,"generation":0},{**g,"checkedAt":None},None,[]):
            self.assertEqual(project_grid(bad),{})
    def test_snapshot_zones_and_sources(self):
        d=json.loads((DATA/"energy.json").read_text())
        approved=project_snapshot(d)
        self.assertNotIn("grid",approved["publication"]["unavailable"])
        self.assertEqual({r["zone"] for r in approved["zones"]},set("NO1 NO2 NO3 NO4 NO5 SE1 SE2 SE3 SE4".split()))
        self.assertTrue(all(r["reuseStatus"]=="provider_public_display_upstream_review" for r in approved["zones"]))
        sample_nordic=approved["zones"][0]
        self.assertFalse(project_snapshot({**d,"zones":[{**sample_nordic,"today":{**sample_nordic["today"],"sourceUrl":"https://example.com/price"}}]})["zones"])
        self.assertIsNone(approved["marketIndex"])
        self.assertTrue(approved["reservoirs"])
        self.assertTrue(approved["weather"])
        self.assertNotIn("unreviewed",project_snapshot({**d,"unreviewed":123}))
        sample=d["europe"][0]
        bad=[{**sample,"licenseInfo":"private use only"},{**sample,"sourceUrl":"https://api.energy-charts.info.example.com/price"},{**sample,"zone":"FI"},{**sample,"marketType":"market_index"}]
        self.assertFalse(project_snapshot({**d,"europe":bad})["europe"])
    def test_economic(self):
        d=json.loads((DATA/"economic-reference-v1.json").read_text())
        self.assertEqual({r["key"] for r in project_economic(d)["series"]},{"eia:RBRTE","eia:RWTC"})
        with self.assertRaises(ValueError):project_economic({**d,"series":[]})
    def test_projection_no_source_mutation(self):
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/"public"
            prior=(DATA/"energy.json").read_bytes()
            write_projection(DATA,out)
            self.assertEqual(prior,(DATA/"energy.json").read_bytes())
            self.assertFalse(json.loads((out/"energy.json").read_text())["commodities"])
            self.assertTrue(project_shared(json.loads((DATA/"entsoe-open.json").read_text()))["series"])
            with self.assertRaises(ValueError):write_projection(DATA,DATA/"output")
