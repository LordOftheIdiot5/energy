import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent.parent/"scripts"))
from company_economics import calculate
P={"provider":"licensed-fixture","observedAt":"2026-12-18T08:00:00Z","license":"test-fixture"}
class CompanyEconomicsTests(unittest.TestCase):
 def test_smelter_physical_margin(self):
  x=calculate({"aluminiumUsdTonne":3000,"powerEurMwh":50,"eurUsd":1.1,"provenance":P})
  self.assertAlmostEqual(x["margins"][0]["value"],3000-50*1.1*14)
 def test_clean_spark_includes_carbon(self):
  x=calculate({"powerEurMwh":100,"ttfEurMwh":40,"ccgtEfficiency":.5,"carbonEurTonne":80,"provenance":P})
  self.assertAlmostEqual(x["margins"][0]["value"],100-80-80*.202/.5)
 def test_refining_321(self):
  x=calculate({"crudeUsdBarrel":70,"gasolineUsdGallon":2,"heatingOilUsdGallon":2.5,"provenance":P})
  self.assertAlmostEqual(x["margins"][0]["value"],(2*84+105)/3-70)
 def test_no_provenance_no_publication(self):
  with self.assertRaises(ValueError):calculate({"aluminiumUsdTonne":3000,"powerEurMwh":50,"eurUsd":1.1})
 def test_invalid_efficiency_rejected(self):
  with self.assertRaises(ValueError):calculate({"powerEurMwh":100,"ttfEurMwh":40,"ccgtEfficiency":.9,"provenance":P})
 def test_negative_power(self):
  x=calculate({"powerEurMwh":-10,"ttfEurMwh":40,"ccgtEfficiency":.5,"carbonEurTonne":80,"provenance":P})
  self.assertAlmostEqual(x["margins"][0]["value"],-10-80-80*.202/.5)
 def test_zero_power(self):
  x=calculate({"aluminiumUsdTonne":3000,"powerEurMwh":0,"eurUsd":1.1,"provenance":P})
  self.assertEqual(x["margins"][0]["value"],3000)
if __name__=="__main__":unittest.main(verbosity=2)