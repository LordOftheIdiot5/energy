import csv,io,sys,unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import eia930_us_grid as e
NOW=datetime(2026,12,2,12,tzinfo=timezone.utc)
def fixture(skip=None,dup=False,missing_forecast=False):
    f=io.StringIO();w=csv.DictWriter(f,fieldnames=list(e.COLS.values()));w.writeheader()
    for ba in e.CORE:
        for h in range(1,25):
            if (ba,h)==skip:continue
            t=datetime(2026,12,1,tzinfo=timezone.utc)+timedelta(hours=h)
            row={e.COLS[k]:v for k,v in {"ba":ba,"region":"test","time":t.strftime("%m/%d/%Y %H:%M:%S"),"demandMW":"1,000","forecastMW":"" if missing_forecast else "980","generationMW":"900","interchangeMW":"-100"}.items()}
            w.writerow(row)
            if dup and ba=="PJM" and h==1:w.writerow(dict(row,**{e.COLS["demandMW"]:"1,001"}))
    return f.getvalue().encode()
class Grid(unittest.TestCase):
    def test_alignment(self):
        r=e.summarize(fixture(),NOW,e.url_for(NOW.date()))
        self.assertEqual((r["date"],r["authorityCount"],r["coreCount"]),("2026-12-01",7,7))
        row=r["authorities"][0]
        self.assertEqual(row["demandMWh"],24000)
        self.assertEqual(row["forecastErrorMWh"],480)
        self.assertEqual(row["interchangeMWhReportedSign"],-2400)
        self.assertEqual(row["hourly"][-1]["hourEndingUtc"],"2026-12-02T00:00:00+00:00")
        self.assertTrue(e.validate_public(r))
    def test_no_fill(self):
        with self.assertRaises(ValueError):e.summarize(fixture(skip=("PJM",1)),NOW,e.url_for(NOW.date()))
    def test_duplicate_conflict(self):
        with self.assertRaises(ValueError):e.summarize(fixture(dup=True),NOW,e.url_for(NOW.date()))
    def test_missing_forecast_is_null(self):
        r=e.summarize(fixture(missing_forecast=True),NOW,e.url_for(NOW.date()))
        self.assertIsNone(r["authorities"][0]["forecastErrorMWh"])
    def test_invalid_units_and_timestamp(self):
        for s in ("nan","infinity","2,1","900000000"):
            with self.assertRaises(ValueError):e.value(s)
        with self.assertRaises(ValueError):e.time_utc("2026-12-01 01:30")
    def test_public_validation(self):
        r=e.summarize(fixture(),NOW,e.url_for(NOW.date()))
        r["authorities"][0]["demandMWh"]+=1
        with self.assertRaises(ValueError):e.validate_public(r)
    def test_source_age(self):
        with self.assertRaises(ValueError):e.summarize(fixture(),NOW+timedelta(days=9),e.url_for(NOW.date()))
if __name__=="__main__":unittest.main()
