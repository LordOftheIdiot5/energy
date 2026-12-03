import datetime as dt, sys, unittest, copy
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from transformer_ppi_n53 import normalize,SERIES
def sample():
    return {"status":"REQUEST_SUCCEEDED","Results":{"series":[{"seriesID":sid,"data":[{"year":str(y),"period":f"M{m:02}","value":str(100+(y-2025)*20+m),"footnotes":[]} for y,m in [(2025,m) for m in range(1,13)]+[(2026,m) for m in range(1,11)]]} for sid in SERIES]}}
class PPI(unittest.TestCase):
    def test_scopes_and_yoy(self):
        d=normalize(sample(),dt.date(2026,12,3))
        self.assertEqual(len(d["series"]),2)
        for s in d["series"]:
            self.assertEqual(s["latest"],"2026-10-01")
            self.assertAlmostEqual(s["yearOverYearPct"],18.182,places=3)
    def test_bad_values_and_duplicates(self):
        for value in ("NaN","-1","0"):
            d=sample();d["Results"]["series"][0]["data"][0]["value"]=value
            with self.assertRaises(ValueError):normalize(d,dt.date(2026,12,3))
        d=sample();d["Results"]["series"][0]["data"].append(d["Results"]["series"][0]["data"][0])
        with self.assertRaises(ValueError):normalize(d,dt.date(2026,12,3))
    def test_wrong_series_and_future(self):
        d=sample();d["Results"]["series"][0]["seriesID"]="OTHER"
        with self.assertRaises(ValueError):normalize(d,dt.date(2026,12,3))
        with self.assertRaises(ValueError):normalize(sample(),dt.date(2026,10,3))
if __name__=="__main__":unittest.main()
