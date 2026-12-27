import json,sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from publication_policy import project_snapshot, project_economic, project_shared, write_projection, project_fuel
DATA=Path(__file__).resolve().parents[1]/"data"
class PublicationPolicy(unittest.TestCase):
    def test_snapshot(self):
        d=json.loads((DATA/"energy.json").read_text())
        approved=project_snapshot(d)
        self.assertTrue(approved["europe"])
        for k in ("market","france","commodities","news"):self.assertFalse(approved[k],k)
        self.assertEqual({row["key"] for row in approved["fuel"]["fuels"]},{"petrol","diesel"})

    def test_fuel_projection_is_allowlisted_and_source_attributed(self):
        from fuel_economics import calculate_fuel
        days=["2026-12-15","2026-12-16","2026-12-17"]
        eia={"FUEL-GASOLINE":[{"date":d,"value":2.5+i*.01} for i,d in enumerate(days)],
             "FUEL-HEATING-OIL":[{"date":d,"value":2.8+i*.01} for i,d in enumerate(days)]}
        fx=[{"date":d,"value":10+i*.01} for i,d in enumerate(days)]
        ssb={"petrol":{"value":25.67,"month":"2026M10"},"diesel":{"value":27.26,"month":"2026M10"}}
        fuel=calculate_fuel(eia,fx,ssb,"2026-12-18")
        approved=project_fuel(fuel)
        self.assertEqual({x["key"] for x in approved["fuels"]},{"petrol","diesel"})
        self.assertEqual(approved["fuels"][0]["observedNok"],25.67)
        self.assertEqual(approved["fuels"][0]["ssbComparisonStatus"],"insufficient_matched_market_days")
        self.assertIsNone(approved["fuels"][0]["gapNok"])
        self.assertEqual(approved["ssbLicense"],"CC BY 4.0")
        self.assertEqual(project_fuel({**fuel,"sources":{**fuel["sources"],"eia":"https://example.com"}}),{})
        self.assertEqual(project_fuel({**fuel,"provider":"unapproved"}),{})
        bad_rows=[{**row,"ssbComparisonMatchedDays":9} if row["key"]=="petrol" else row for row in fuel["fuels"]]
        self.assertEqual(project_fuel({**fuel,"fuels":bad_rows}),{})

    def test_independent_retail_projection(self):
        raw={"observedRetailSource":"SSB table 09654 via Nordl Market Data","observedRetail":{"petrol":{"history":[{"month":"2026M09","value":19.42},{"month":"2026M10","value":25.67},{"month":"2099M01","value":30},{"month":"2026M11","value":float("nan")}]}}}
        out=project_fuel(raw)
        self.assertEqual(out["observedRetail"]["petrol"]["value"],25.67)
        self.assertEqual(len(out["observedRetail"]["petrol"]["history"]),2)
        self.assertNotIn("fuels",out)
        self.assertEqual(project_fuel(out),out)
        self.assertEqual(project_fuel({**raw,"observedRetailSource":"unknown"}),{})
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
        self.assertNotIn("flowsUnconfirmed",p)
        doubt={"areas":["DK2","SE4"],"mw":900,"comparedWith":"Energinet"}
        self.assertEqual(project_grid({**g,"flowsUnconfirmed":[{**doubt,"raw":1},{**doubt,"areas":["<b>","SE4"]},{**doubt,"mw":-1}]})["flowsUnconfirmed"],[doubt])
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
        self.assertIsNone(project_snapshot({**d,"marketIndex":{"zone":"GB","mean":5}})["marketIndex"])  # the whole rule: test_gb_index.py
        self.assertTrue(approved["reservoirs"])
        self.assertTrue(approved["weather"])
        self.assertNotIn("unreviewed",project_snapshot({**d,"unreviewed":123}))
        sample=d["europe"][0]
        bad=[{**sample,"licenseInfo":"private use only"},{**sample,"sourceUrl":"https://api.energy-charts.info.example.com/price"},{**sample,"zone":"FI"},{**sample,"marketType":"market_index"}]
        self.assertFalse(project_snapshot({**d,"europe":bad})["europe"])
    def test_eds_explicit_allowlist(self):
        from price_rights import EDS_LICENSE,eds_permitted
        d=json.loads((DATA/"energy.json").read_text())
        sample={**d["europe"][0],"zone":"SE3","name":"Central Sweden","country":"SE","priceSource":"Energi Data Service / Energinet (DayAheadPrices)","licenseInfo":EDS_LICENSE,
                "sourceUrl":"https://api.energidataservice.dk/dataset/DayAheadPrices?start=2026-12-12T23:00&end=2026-12-13T23:00&timezone=UTC"}
        kept=project_snapshot({**d,"europe":[sample]})["europe"]
        self.assertEqual([r["zone"] for r in kept],["SE3"])
        self.assertEqual(kept[0]["licenseInfo"],EDS_LICENSE)
        # Existing snapshots must stay fixed points of the projection (build gate assert_public).
        self.assertEqual(project_snapshot(d),d)
        bad=[{**sample,"zone":"FR"},{**sample,"zone":"NO1"},
             {**sample,"licenseInfo":EDS_LICENSE+" private use only"},{**sample,"licenseInfo":"CC BY 4.0"},
             {**sample,"sourceUrl":"http://api.energidataservice.dk/dataset/DayAheadPrices?x"},
             {**sample,"sourceUrl":"https://api.energidataservice.dk.example.com/dataset/DayAheadPrices"},
             {**sample,"sourceUrl":"https://api.energidataservice.dk/dataset/Elspotprices?x"},
             {**sample,"sourceUrl":"https://api.energy-charts.info/price?bzn=SE3"},
             {**sample,"complete":False},{**sample,"unit":"EUR/MWh"}]
        self.assertFalse(project_snapshot({**d,"europe":bad})["europe"])
        # The EDS licence never widens the Energy-Charts gate, and vice versa.
        self.assertFalse(eds_permitted("SE3","CC BY 4.0",sample["sourceUrl"]))
        self.assertFalse(eds_permitted("FR",EDS_LICENSE,sample["sourceUrl"]))
    def test_attributed_restricted_zones(self):
        # Owner decision 21 Dec 2026: FI and ES shown with attribution, only when explicitly marked.
        from price_rights import RIGHTS_BASIS,permitted,attributed
        d=json.loads((DATA/"energy.json").read_text(encoding="utf-8"))
        # Any published row, dressed as an Energy-Charts one: the file has none while that source is down.
        sample={**d["europe"][0],"sourceUrl":"https://api.energy-charts.info/price?bzn=FI"}
        for k in ("previousDay","nextDay"):sample.pop(k,None)
        restricted="The data provided herein is for private and internal use only."
        shown={**sample,"zone":"FI","licenseInfo":restricted,"priceSource":"Energy-Charts.info (Fraunhofer ISE)","rightsBasis":RIGHTS_BASIS}
        out=project_snapshot({**d,"europe":[shown]})["europe"]
        self.assertEqual([(r["zone"],r["rightsBasis"]) for r in out],[("FI",RIGHTS_BASIS)])
        bad=[{**shown,"rightsBasis":"x"},{**shown,"zone":"PT"},{**shown,"zone":"NO2","rightsBasis":None},
             {**shown,"sourceUrl":"https://example.com/price"}]
        self.assertFalse(project_snapshot({**d,"europe":bad})["europe"])
        self.assertFalse(permitted("FI",restricted))  # never enters the open history or archive
        self.assertFalse(attributed("NO2",RIGHTS_BASIS))
    def test_energy_charts_zones_unchanged(self):
        from price_rights import OPEN_ZONES,EDS_ZONES
        self.assertNotIn("SE3",OPEN_ZONES)
        # Energinet backs up the zones in its dataset (owner decision 19 Dec 2026); each day is judged on its own source.
        self.assertEqual(EDS_ZONES,{"SE3","SE4","NO2","DK1","DK2","DE-LU"})
        self.assertTrue({"DK1","DK2","NO2","SE4","DE-LU"}<=OPEN_ZONES)
    def test_economic(self):
        d=json.loads((DATA/"economic-reference-v1.json").read_text())
        self.assertEqual({r["key"] for r in project_economic(d)["series"]},{"eia:RBRTE","eia:RWTC","eia:RNGWHHD","eia:HEATING-OIL","eia:GASOLINE"})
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
