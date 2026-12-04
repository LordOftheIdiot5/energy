import csv,io,sys,unittest
from datetime import datetime,timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import ember_renewables as e
NOW=datetime(2026,12,4,16,tzinfo=timezone.utc)
MOD="Tue, 01 Dec 2026 19:21:39 GMT"
def fixture(kind,duplicate=False):
    p="Year" if kind=="yearly" else "Date";headers=["Area","ISO 3 code",p,"Area type","Electricity source","Is aggregated source","Generation (TWh)","Share of generation (%)","Continent"]+(["Capacity (GW)"] if kind=="yearly" else [])
    buf=io.StringIO();w=csv.writer(buf);w.writerow(headers)
    for i in range(160 if kind=="yearly" else 65):
        row=[f"Area {i}","", "2025" if kind=="yearly" else "2026-10-01","Country or economy","Solar","False","0","0","Europe"]+([""] if kind=="yearly" else [])
        w.writerow(row)
        if duplicate and i==0:w.writerow(row)
    return buf.getvalue().encode()
class Ember(unittest.TestCase):
    def test_exact_zero_and_missing(self):
        for kind in e.SOURCES:
            x=e.project(kind,fixture(kind),MOD,NOW);g=x["geographies"][0]["rows"][0]
            self.assertEqual(g["solar"]["twh"],0)
            self.assertIsNone(g["wind"])
            if kind=="yearly":self.assertIsNone(g["solar"]["gw"])
    def test_duplicate_rejected(self):
        with self.assertRaises(ValueError):e.project("yearly",fixture("yearly",True),MOD,NOW)
    def test_no_incomplete_period(self):
        self.assertIsNone(e.period("2026","yearly",NOW));self.assertIsNone(e.period("2026-12-01","monthly",NOW))
        self.assertEqual(e.period("2026-11-01","monthly",NOW),"2026-11")
