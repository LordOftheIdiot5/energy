import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent.parent/"scripts"))
from ssb_fuel import collect
class SSBTests(unittest.TestCase):
 def test_normalizes_both_products(self):
  def fake(q):
   return {"dimension":{"PetroleumProd":{"category":{"index":{"031":0,"035":1}}},"Tid":{"category":{"index":{"2026M09":0,"2026M10":1}}}},"value":[25.1,25.6,26.4,27.0]}
  d=collect(fake)
  self.assertEqual(d["byFuel"]["petrol"]["value"],25.6)
  self.assertEqual(d["byFuel"]["diesel"]["value"],27.0)
  self.assertEqual(d["license"],"CC BY 4.0")
 def test_rejects_incomplete_products(self):
  def fake(q):return {"dimension":{"PetroleumProd":{"category":{"index":{"031":0}}},"Tid":{"category":{"index":{"2026M10":0}}}},"value":[25.6]}
  with self.assertRaises(ValueError):collect(fake)
if __name__=="__main__":unittest.main(verbosity=2)
