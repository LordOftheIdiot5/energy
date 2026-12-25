import json,os,tempfile,unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import energy_geography as g
from energy_geography import normalize,get_all
from hydro_validation import model
class GeoTests(unittest.TestCase):
    def test_points(self):
        r=normalize("stations",[{"properties":{"OBJECTID":1,"vannkraftverkNr":4},"geometry":{"type":"Point","coordinates":[10,61]}}])
        self.assertEqual(r[0]["vannkraftverkNr"],4)
        self.assertEqual(r[0]["geometry"],[10,61])
    def test_invalid(self):
        with self.assertRaises(ValueError): normalize("stations",[{"properties":{"OBJECTID":1},"geometry":{"type":"Point","coordinates":[100,61]}}])
    def test_partial(self):
        with self.assertRaises(ValueError): get_all("stations",lambda url,timeout: {"count":2} if "returnCountOnly" in url else {"type":"FeatureCollection","features":[]})
    def test_polygon(self):
        p=[[[10,60],[11,60],[11,61],[10,60]]]
        self.assertEqual(len(normalize("catchments",[{"properties":{"OBJECTID":1},"geometry":{"type":"Polygon","coordinates":p}}])[0]["geometry"]),1)
    def test_empty_model(self):
        self.assertEqual(model([])["evaluated"],0)
    def test_model(self):
        rows=[{"year":y,"week":w,"fill_pct":60-w} for y in range(1995,2020) for w in range(1,40)]
        r=model(rows)
        self.assertGreater(r["evaluated"],100)
        self.assertEqual(r["seasonal_mae_pp"],0)
        self.assertEqual(r["interval_coverage"],1)
class PrivateOwners(unittest.TestCase):
    """No private person is published as the owner of a planned water power station. The names here are made up."""
    OWNERS=["Kari Eksempel","KARI EKSEMPEL","Eksempel","Elva Kraft AS v/ Kari Eksempel","Elva Kraft AS","STATKRAFT ENERGI AS","Eksempel kommune",""]
    SHOWN=["","","","","Elva Kraft AS","STATKRAFT ENERGI AS","Eksempel kommune",""]
    def answer(self,url,timeout):
        if "returnCountOnly" in url: return {"count":len(self.OWNERS)}
        return {"type":"FeatureCollection","features":[{"properties":{"OBJECTID":i+1,"vannkraftStasjonNr":i+1,"vannkraftStasjonNavn":"X","konsesjonStatus":5,"vannkraftverkEier":o},"geometry":{"type":"Point","coordinates":[10,61]}} for i,o in enumerate(self.OWNERS)]}
    def test_the_collector_keeps_companies_only(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/"nve-projects-v1.json"
            g.refresh("projects",folder,self.answer)
            first=path.read_text(encoding="utf-8");d=json.loads(first)
            self.assertEqual([r["vannkraftverkEier"] for r in d["rows"]],self.SHOWN)
            self.assertEqual(d["owners_not_shown"],4)
            g.refresh("projects",folder,None)
            self.assertEqual(path.read_text(encoding="utf-8"),first,"a clean and new file is left alone")
    def test_an_older_file_is_cleaned_even_when_it_is_new_enough(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/"nve-projects-v1.json";now=g.datetime.now(g.timezone.utc).isoformat()
            path.write_text(json.dumps({"generated":now,"rows":[{"id":1,"vannkraftverkEier":"Kari Eksempel"}],"changes":[]}),encoding="utf-8")
            g.refresh("projects",folder,None)
            self.assertNotIn("Kari",path.read_text(encoding="utf-8"))
    # Fetch runs all tests before it collects. It cleans an older copy itself, so this must not stop it.
    @unittest.skipIf(os.environ.get("GITHUB_WORKFLOW")=="Fetch","Fetch cleans the file itself")
    def test_the_published_file(self):
        d=json.loads((Path(__file__).resolve().parents[1]/"data/nve-projects-v1.json").read_text(encoding="utf-8"))
        # counts only: a failing test must not print a name
        self.assertEqual(sum(1 for r in d["rows"] if r.get("vannkraftverkEier") and (not g.COMPANY.search(r["vannkraftverkEier"]) or g.PERSON_IN.search(r["vannkraftverkEier"]))),0)
        self.assertEqual(d["owners_not_shown"],sum(1 for r in d["rows"] if r.get("ownerNotShown")))
        self.assertGreater(sum(1 for r in d["rows"] if r.get("vannkraftverkEier")),900)
        self.assertEqual({k for c in d["changes"] for k in c}-{"station_id","name","before","after","observed_at"},set(),"no owner in the changes either")
if __name__=="__main__": unittest.main()
