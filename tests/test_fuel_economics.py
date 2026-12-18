import sys,unittest
from datetime import date,timedelta
sys.path.insert(0,str(__import__("pathlib").Path(__file__).parent.parent/"scripts"))
from fuel_economics import calculate_fuel,tax_rates
class FuelTests(unittest.TestCase):
 def test_tax_schedule(self):
  self.assertEqual(tax_rates("petrol","2026-03-31"),{"road":3.77,"co2":3.8})
  self.assertEqual(tax_rates("petrol","2026-04-01"),{"road":0.0,"co2":3.8})
  self.assertEqual(tax_rates("diesel","2026-05-01"),{"road":0.0,"co2":3.09})
  self.assertEqual(tax_rates("diesel","2026-09-01"),{"road":2.28,"co2":3.09})
 def test_model_and_independent_ssb_anchor(self):
  start=date(2026,9,1);dates=[start+timedelta(days=i) for i in range(100)]
  fx=[{"date":d.isoformat(),"value":10+i*.001} for i,d in enumerate(dates)]
  gas=[{"date":d.isoformat(),"value":2.5+i*.002} for i,d in enumerate(dates)]
  heat=[{"date":d.isoformat(),"value":2.8+i*.001} for i,d in enumerate(dates)]
  d=calculate_fuel({"FUEL-GASOLINE":gas,"FUEL-HEATING-OIL":heat},fx,{"petrol":{"value":20.5,"month":"2026M10"}},dates[-1])
  self.assertEqual(len(d["fuels"]),2);p=d["fuels"][0]
  self.assertAlmostEqual(p["modelledTotalNokPerLitre"],((2.5+99*.002)/3.785411784*(10+.099)+7.57)*1.25,places=4)
  self.assertEqual(p["ssbObservedNokPerLitre"],20.5);self.assertIsNotNone(p["gapVsSsbNokPerLitre"])
  self.assertEqual(d["fuels"][1]["status"],"modelled benchmark, not observed pump price")
 def test_rejects_duplicate_or_invalid(self):
  rows=[{"date":"2026-12-01","value":2},{"date":"2026-12-01","value":3}]
  with self.assertRaises(ValueError):calculate_fuel({"FUEL-GASOLINE":rows},[{"date":"2026-12-01","value":10}])
  with self.assertRaises(ValueError):calculate_fuel({"FUEL-GASOLINE":[{"date":"2026-12-01","value":float("nan")}]},[{"date":"2026-12-01","value":10}])

 def test_market_api_observation_date_schema(self):
  d=calculate_fuel({"FUEL-GASOLINE":[{"observation_date":"2026-12-17","value":2.5}],
                    "FUEL-HEATING-OIL":[{"observation_date":"2026-12-17","value":2.8}]},
                   [{"observation_date":"2026-12-17","value":10.0}])
  self.assertEqual(len(d["fuels"]),2)
  self.assertEqual(d["fuels"][0]["reportedPeriod"],"2026-12-17")

 def test_no_mixing_dates_without_fx(self):
  out=calculate_fuel({"FUEL-GASOLINE":[{"date":"2026-12-01","value":2}]},[{"date":"2026-12-02","value":10}])
  self.assertEqual(out["fuels"],[])
if __name__=="__main__":unittest.main(verbosity=2)

