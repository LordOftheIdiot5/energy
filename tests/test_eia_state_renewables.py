import sys,unittest
from datetime import datetime,timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from eia_state_renewables import row_projection,metric
NOW=datetime(2026,12,4,tzinfo=timezone.utc)
class StateTests(unittest.TestCase):
    def test_exact_sector(self):
        self.assertEqual(row_projection("annual",(2025,"TX","Total Electric Power Industry","Wind",0),"Final",NOW),("TX","2025","wind","Final",{"mwh":0}))
        self.assertIsNone(row_projection("annual",(2025,"TX","Electric Generators, Electric Utilities","Wind",8),"Final",NOW))
    def test_missing_and_signed(self):
        self.assertIsNone(metric(None))
        self.assertEqual(metric(-1),-1)
        with self.assertRaises(ValueError):metric(-1,True)
    def test_capacity(self):
        self.assertEqual(row_projection("capacity",(2025,"CA","Total Electric Power Industry","Solar Thermal and Photovoltaic",0,0,32,28),"Final",NOW)[-1],{"nameplateMw":32,"summerMw":28})
    def test_month_status(self):
        self.assertEqual(row_projection("monthly",(2026,9,"US-Total","Total Electric Power Industry","Wind",1),"Preliminary",NOW)[:4],("US-TOTAL","2026-09","wind","Preliminary"))
        with self.assertRaises(ValueError):row_projection("monthly",(2026,12,"TX","Total Electric Power Industry","Wind",1),"Preliminary",NOW)

    def test_capacity_national_alias(self):
        self.assertEqual(row_projection("capacity",(2025,"US","Total Electric Power Industry","Wind",0,0,2,1),"Final",NOW)[0],"US-TOTAL")
