import sys,unittest
from datetime import date,timedelta
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent.parent/"scripts"))
from fuel_economics import calculate_fuel,tax_rates

class FuelTests(unittest.TestCase):
 def test_tax_schedule(self):
  self.assertEqual(tax_rates("petrol","2026-03-31"),{"road":3.77,"co2":3.8})
  self.assertEqual(tax_rates("petrol","2026-04-01"),{"road":0.0,"co2":3.8})
  self.assertEqual(tax_rates("diesel","2026-05-01"),{"road":0.0,"co2":3.09})
  self.assertEqual(tax_rates("diesel","2026-09-01"),{"road":2.28,"co2":3.09})

 def test_model_and_ssb_comparison_use_same_sample_week(self):
  start=date(2026,9,1)
  dates=[]
  for i in range(100):
   d=start+timedelta(days=i)
   if d.weekday()<5:
    dates.append(d)
  fx=[{"date":d.isoformat(),"value":10+i*.001} for i,d in enumerate(dates)]
  gas=[{"date":d.isoformat(),"value":2.5+i*.002} for i,d in enumerate(dates)]
  heat=[{"date":d.isoformat(),"value":2.8+i*.001} for i,d in enumerate(dates)]
  d=calculate_fuel({"FUEL-GASOLINE":gas,"FUEL-HEATING-OIL":heat},fx,
                   {"petrol":{"value":20.5,"month":"2026M10"}},dates[-1])
  self.assertEqual(len(d["fuels"]),2)
  p=d["fuels"][0]
  self.assertEqual(p["ssbObservedNokPerLitre"],20.5)
  self.assertEqual(p["ssbComparisonWeekStart"],"2026-10-12")
  self.assertEqual(p["ssbComparisonWeekEnd"],"2026-10-18")
  self.assertEqual(p["ssbComparisonMatchedDays"],5)
  self.assertEqual(p["ssbComparisonStatus"],"matched_week_proxy")
  sample=[]
  for day in dates:
   if "2026-10-12"<=day.isoformat()<="2026-10-18":
    i=dates.index(day)
    duty=tax_rates("petrol",day)
    product=(2.5+i*.002)/3.785411784*(10+i*.001)
    sample.append((product+duty["road"]+duty["co2"])*1.25)
  expected=sum(sample)/len(sample)
  self.assertAlmostEqual(p["ssbComparisonModelledNokPerLitre"],expected,places=4)
  self.assertAlmostEqual(p["gapVsSsbNokPerLitre"],expected-20.5,places=4)
  self.assertAlmostEqual(p["gapNok"],expected-20.5,places=2)
  self.assertEqual(p["reportedPeriod"],dates[-1].isoformat())
  self.assertNotEqual(p["reportedPeriod"],p["ssbComparisonWeekStart"])
  self.assertIsNone(d["fuels"][1]["gapNok"])
  self.assertEqual(d["fuels"][1]["status"],"modelled benchmark, not observed pump price")

 def test_october_2026_real_observation_fixture(self):
  days=["2026-10-12","2026-10-13","2026-10-14","2026-10-15","2026-10-16"]
  petrol=[3.02,2.988,2.987,2.89,2.968]
  diesel=[4.58,4.871,4.834,4.721,4.804]
  fx=[9.5658,9.5357,9.4716,9.5039,9.441]
  eia={"FUEL-GASOLINE":[{"date":d,"value":v} for d,v in zip(days,petrol)],
       "FUEL-HEATING-OIL":[{"date":d,"value":v} for d,v in zip(days,diesel)]}
  rates=[{"date":d,"value":v} for d,v in zip(days,fx)]
  ssb={"petrol":{"value":25.67,"month":"2026M10"},
       "diesel":{"value":27.26,"month":"2026M10"}}
  out=calculate_fuel(eia,rates,ssb,"2026-12-18")
  p,di=out["fuels"]
  self.assertAlmostEqual(p["ssbComparisonModelledNokPerLitre"],18.7851,places=4)
  self.assertAlmostEqual(di["ssbComparisonModelledNokPerLitre"],21.6559,places=4)
  self.assertAlmostEqual(p["gapNok"],-6.8849,places=2)
  self.assertAlmostEqual(di["gapNok"],-5.6041,places=2)

 def test_latest_eia_market_inputs_are_dated_and_typed(self):
  days=["2026-12-15","2026-12-16"]
  eia={
   "OIL-BRENT":[{"date":d,"value":83.33+i} for i,d in enumerate(days)],
   "FUEL-GASOLINE":[{"date":d,"value":2.12+i*.01} for i,d in enumerate(days)],
   "FUEL-HEATING-OIL":[{"date":d,"value":3.051+i*.01} for i,d in enumerate(days)],
   "FUEL-GASOLINE":[{"date":d,"value":2.12+i*.01} for i,d in enumerate(days)],
   "FUEL-HEATING-OIL":[{"date":d,"value":3.051+i*.01} for i,d in enumerate(days)]
  }
  fx=[{"date":d,"value":10.0+i*.01} for i,d in enumerate(days)]
  out=calculate_fuel(eia,fx,{},days[-1])
  mi=out["marketInputs"]
  self.assertEqual(mi["brentUsdBarrel"]["value"],84.33)
  self.assertEqual(mi["brentUsdBarrel"]["date"],"2026-12-16")
  self.assertEqual(mi["brentUsdBarrel"]["unit"],"USD/barrel")
  self.assertEqual(mi["gasolineUsdGallon"]["source"],"U.S. EIA")
  self.assertEqual(mi["heatingOilUsdGallon"]["sourceUrl"],"https://www.eia.gov/dnav/pet/hist/EER_EPD2F_PF4_Y35NY_DPGd.htm")

 def test_no_same_week_data_means_no_residual(self):
  dates=[date(2026,9,1)+timedelta(days=i) for i in range(20)]
  fx=[{"date":x.isoformat(),"value":10.0} for x in dates]
  gas=[{"date":x.isoformat(),"value":2.5} for x in dates]
  out=calculate_fuel({"FUEL-GASOLINE":gas},fx,
                     {"petrol":{"value":25.0,"month":"2026M10"}},dates[-1])
  p=out["fuels"][0]
  self.assertEqual(p["ssbComparisonStatus"],"insufficient_matched_market_days")
  self.assertIsNone(p["gapNok"])
  self.assertIsNone(p["gapVsSsbNokPerLitre"])

 def test_rejects_duplicate_or_invalid(self):
  rows=[{"date":"2026-12-01","value":2},{"date":"2026-12-01","value":3}]
  with self.assertRaises(ValueError):
   calculate_fuel({"FUEL-GASOLINE":rows},[{"date":"2026-12-01","value":10}])
  with self.assertRaises(ValueError):
   calculate_fuel({"FUEL-GASOLINE":[{"date":"2026-12-01","value":float("nan")}]},
                  [{"date":"2026-12-01","value":10}])

 def test_market_api_observation_date_schema(self):
  d=calculate_fuel({"FUEL-GASOLINE":[{"observation_date":"2026-12-17","value":2.5}],
                    "FUEL-HEATING-OIL":[{"observation_date":"2026-12-17","value":2.8}]},
                   [{"observation_date":"2026-12-17","value":10.0}])
  self.assertEqual(len(d["fuels"]),2)
  self.assertEqual(d["fuels"][0]["reportedPeriod"],"2026-12-17")

 def test_no_mixing_dates_without_fx(self):
  out=calculate_fuel({"FUEL-GASOLINE":[{"date":"2026-12-01","value":2}]},
                     [{"date":"2026-12-02","value":10}])
  self.assertEqual(out["fuels"],[])

if __name__=="__main__":
 unittest.main(verbosity=2)
