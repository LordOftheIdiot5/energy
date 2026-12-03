import json,unittest,sys,copy
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
from grid_manufacturing_validation import validate
class Manufacturing(unittest.TestCase):
 def test_reviewed_records(self):
  d=json.loads((ROOT/"data/grid-manufacturing-projects-v1.json").read_text())
  self.assertTrue(validate(d));self.assertEqual(len(d["rows"]),8)
  self.assertEqual(len({x["listingId"] for x in d["rows"]}),6)
  rows={x["id"]:x for x in d["rows"]}
  self.assertEqual(rows["gallman-he"]["target"],"2029")
  self.assertEqual(rows["fort-worth-hps"]["metrics"][0][2],"CADm_per_year")
  self.assertEqual(rows["butler-clf"]["metrics"][1][2],"percent_upper_bound")
  for key,val in (("status","operational"),("source","https://example.com/"),("target","tomorrow")):
   bad=copy.deepcopy(d);bad["rows"][0][key]=val
   with self.assertRaises(ValueError):validate(bad)
if __name__=="__main__":unittest.main()
