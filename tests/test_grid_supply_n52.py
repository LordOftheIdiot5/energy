import json,sys,unittest,copy
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
from grid_supply_validation import validate
class GridSupply(unittest.TestCase):
 def setUp(self):self.d=json.loads((ROOT/"data/grid-supply-v1.json").read_text())
 def test_valid(self):
  self.assertTrue(validate(self.d))
  self.assertEqual(len(self.d["indicators"]),19)
  self.assertEqual(len(self.d["events"]),7)
 def test_international_scope(self):
  rows={r["id"]:r for r in self.d["indicators"]}
  self.assertEqual(rows["india-transform-capacity"]["value"]-rows["india-transform-capacity"]["baseline"],867)
  self.assertEqual(rows["india-grid-length"]["value"]-rows["india-grid-length"]["baseline"],139000)
  self.assertEqual(rows["us-miso-investment"]["kind"],"approved_portfolio_estimate")
  self.assertEqual(rows["no-investment"]["upper"],200)
  self.assertIn("Ontario",rows["ca-on-lines"]["region"])
  self.assertIn("NEM",rows["au-lines"]["region"])
 def test_invalid_claims(self):
  for key,val in [("kind","confirmed_shortage"),("value",-1),("published","2099-01-01"),("source","unknown")]:
   d=copy.deepcopy(self.d);d["indicators"][0][key]=val
   with self.assertRaises(ValueError):validate(d)
 def test_page(self):
  s=(ROOT/"grid-supply.html").read_text()
  for v in ("2,820","119","34,000","12–30","KONČAR","Hammond Power Solutions","Cleveland-Cliffs","not commissioned capacity"):
   self.assertIn(v,s)
  self.assertIn('href="grid-supply.html"',(ROOT/"index.html").read_text())
  self.assertIn('href="grid-supply-chains.html"',(ROOT/"us-grid.html").read_text())
if __name__=="__main__":unittest.main()
