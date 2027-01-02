import csv,io,sys,unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import eia930_us_grid as e
NOW=datetime(2026,12,2,12,tzinfo=timezone.utc)
def fixture(skip=None,dup=False,missing_forecast=False,day=datetime(2026,12,1,tzinfo=timezone.utc),hours=24,extra=None):
    f=io.StringIO();w=csv.DictWriter(f,fieldnames=list(e.COLS.values())+([extra] if extra else []));w.writeheader()
    for ba in e.CORE:
        for h in range(1,hours+1):
            if (ba,h)==skip:continue
            t=day+timedelta(hours=h)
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
class NewHalfYear(unittest.TestCase):
    """EIA starts a new file on 1 January and 1 July; on 2 January 2027 the collector stopped because the new file had no whole day."""
    NOW=datetime(2027,1,2,1,tzinfo=timezone.utc)
    def old(self,days=(28,29,30)):
        parts=[fixture(day=datetime(2026,12,d,tzinfo=timezone.utc)).decode().splitlines(keepends=True) for d in days]
        return "".join([parts[0][0]]+[x for p in parts for x in p[1:]]).encode()
    def new(self,**k):return fixture(day=datetime(2027,1,1,6,tzinfo=timezone.utc),hours=5,**k)
    def test_when_two_files_are_needed(self):
        for day,want in (("2026-12-31",None),("2027-01-01",None),("2027-01-02","2026_Jul_Dec"),("2027-01-16","2026_Jul_Dec"),("2027-01-17",None),("2027-07-02","2027_Jan_Jun"),("2027-07-17",None)):
            got=e.earlier_url(datetime.fromisoformat(day+"T05:00:00+00:00"))
            self.assertEqual(got and got[-16:-4],want,day)
    def test_the_days_before_are_kept(self):
        url=e.url_for(self.NOW.date()-timedelta(days=1))
        with self.assertRaises(ValueError):e.summarize(self.new(),self.NOW,url)
        r=e.summarize(e.join(self.old(),self.new(),self.NOW),self.NOW,url)
        self.assertEqual((r["date"],[x["date"] for x in r["authorities"][0]["daily"]]),("2026-12-30",["2026-12-28","2026-12-29","2026-12-30"]))
        self.assertTrue(e.validate_public(r))
        good={"url":e.earlier_url(self.NOW),"sha256":"a"*64}
        self.assertTrue(e.validate_public({**r,"earlierSource":good}))
        for bad in ({**good,"url":url},{**good,"sha256":"x"},{"url":good["url"]}):
            with self.assertRaises(ValueError):e.validate_public({**r,"earlierSource":bad})
    def test_old_rows_and_new_columns(self):
        j=e.join(self.old((1,30)),self.new(extra="A new column"),self.NOW).decode()
        self.assertNotIn("12/01/2026",j);self.assertIn("12/30/2026",j);self.assertNotIn("A new column",j)
    def test_a_conflict_between_the_files_stops(self):
        other=fixture(day=datetime(2026,12,30,tzinfo=timezone.utc),hours=5).replace(b"1,000",b"1,001")
        with self.assertRaises(ValueError):e.normalize(e.join(self.old(),other,self.NOW),self.NOW)
if __name__=="__main__":unittest.main()
