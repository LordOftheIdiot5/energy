import sys,json,tempfile
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from solar_wind import aggregate,project,technology,places

class SolarWind(unittest.TestCase):
    def test_missing_and_excluded(self):
        rows=[{"region":"X","tech":"Solar","status":"planned","mw":None},{"region":"X","tech":"Solar","status":"planned","mw":2},{"region":"X","tech":"Coal","status":"planned","mw":99}]
        self.assertEqual(aggregate(rows,"region","tech","status","mw"),[{"region":"X","technology":"Solar","status":"planned","records":2,"known_mw":2,"missing_mw":1}])
    def test_source_specific_names(self):
        for name in ('Onshore Wind Turbine','Offshore Wind Turbine','Wind Onshore','Wind Offshore'):
            self.assertEqual(technology(name),'Wind')
        for name in ('Solar Photovoltaic','Solar Photovoltaics','Solar Thermal with Energy Storage'):
            self.assertEqual(technology(name),'Solar')
    def test_actual_approved_sources(self):
        data=project(Path(__file__).resolve().parents[1]/"data")
        for s in data["sources"]:
            self.assertEqual({r["technology"] for r in s["rows"]},{"Solar","Wind"})
            self.assertTrue(all(r["records"]>=r["missing_mw"] for r in s["rows"]))
            print(s["id"],sum(r["records"] for r in s["rows"]),len(s["rows"]))
    def test_exact_geography_partitions(self):
        root=Path(__file__).resolve().parents[1]/"data"
        with tempfile.TemporaryDirectory() as td:
            out=Path(td)/"renewable-places";doc=places(root,project(root),out)
            for s in doc["sources"]:
                self.assertEqual(sum(g["records"] for g in s["geographies"]),sum(r["records"] for r in s["rows"]))
                for g in s["geographies"]:
                    part=json.loads((out/Path(g["path"]).name).read_text())
                    self.assertEqual(part["region"],g["region"])
                    self.assertEqual(len(part["rows"]),g["records"])
                print("RENEWABLE_GEOGRAPHIES",s["id"],len(s["geographies"]),sum(g["records"] for g in s["geographies"]))
