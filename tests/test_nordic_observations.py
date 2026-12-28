import json,tempfile,unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from nordic_observations import *
class NordicObservationsTests(unittest.TestCase):
    def test_station_and_hydro(self):
        license="https://data.norge.no/nlod/en"
        rows=normalize_stations({"license":license,"data":[{"stationId":"1.2.0","stationName":"Test","latitude":60,"longitude":10,"stationStatusName":"Aktiv","seriesList":[{"parameter":1001}]}]})
        self.assertEqual(select_samples(rows)[0]["stationId"],"1.2.0")
        d={"license":license,"data":[{"stationId":"1.2.0","parameter":1001,"unit":"m3/s","versionNo":1,"observations":[{"time":"2026-11-17T11:00:00Z","value":0,"quality":2,"correction":0},{"time":"2026-11-18T11:00:00Z","value":None}]}]}
        row=hydro_rows(d,{"1.2.0"})[0]
        self.assertEqual(row["value"],0);self.assertEqual(row["quality"],2)
        with self.assertRaises(ValueError):normalize_stations({"license":"private","data":[]})
    def test_fingrid_archive(self):
        p={"datasetId":192,"startTime":"2026-11-17T00:00:00Z","endTime":"2026-11-17T00:03:00Z","value":100}
        rows=fg_rows({"data":[p]},192);self.assertEqual(len(rows),1)
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);store(root,"fingrid",rows,"2026-11-17T01:00:00+00:00");store(root,"fingrid",rows,"2026-11-17T02:00:00+00:00")
            archive=root/"observations/fingrid/2026-11.json"
            self.assertEqual(len(json.loads(archive.read_text())["rows"]),1)
            store(root,"fingrid",fg_rows([dict(p,value=101)],192),"2026-11-17T03:00:00+00:00")
            self.assertEqual(len(json.loads(archive.read_text())["rows"]),2)
            self.assertEqual(json.loads((root/"fingrid-v1.json").read_text())["rows"][0]["value"],101)
            self.assertIn("observations/fingrid/2026-11.json",list(public_files(root)))

class WindWindowTests(unittest.TestCase):
    start = datetime(2026, 11, 30, 14, tzinfo=timezone.utc)
    step = timedelta(minutes=3)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def sample(self, i, value=100, dataset=181):
        t = self.start + i * self.step
        return fg_rows([dict(datasetId=dataset, startTime=t.isoformat(),
                             endTime=(t+self.step).isoformat(), value=value)], dataset)[0]

    def save(self, rows, i):
        stamp = (self.start + i*self.step).isoformat()
        store(self.root, "fingrid", rows, stamp)
        return json.loads((self.root/"fingrid-v1.json").read_bytes())["rows"]

    def test_hour_boundary_and_partial_tail(self):
        # A rolling request can include up to 19 intervals in the new hour.
        self.save([self.sample(i) for i in range(-20,460)], 460)
        for tail in (0, 5, 19, 20):
            end = 480 + tail
            result = self.save([self.sample(i) for i in range(tail,end)], end)
            expected = [self.sample(i)["time"] for i in range(tail//20*20, end)]
            self.assertEqual([r["time"] for r in result], expected)
            self.assertEqual(result[0]["retrievedAt"], (self.start+(480 if tail<20 else end)*self.step).isoformat())

    def test_revised_sample_and_real_gap(self):
        self.save([self.sample(i) for i in range(-20,460) if i!=159], 460)
        result = self.save([self.sample(i, 0 if i==9 else 100) for i in range(5,485) if i!=159], 485)
        self.assertEqual(len(result),484)
        self.assertEqual(result[9]["value"],0)
        self.assertNotIn(self.sample(159)["time"],[r["time"] for r in result])
        archive = json.loads((self.root/"observations/fingrid/2026-11.json").read_bytes())
        self.assertEqual([r["value"] for r in archive["rows"] if r["time"]==self.sample(9)["time"]],[100,0])

    def test_archive_overlap_only_verified_and_known(self):
        # Simulate a cold v1 cache, with the left edge in the previous month.
        self.save([self.sample(i) for i in range(4)],4)
        self.save([self.sample(1, 75)],5)
        path = self.root/"observations/fingrid/2026-11.json"
        archive = json.loads(path.read_bytes())
        archive["rows"][2]["value"] = 666  # invalid revision hash
        archive["rows"][3]["firstRetrievedAt"] = (self.start+501*self.step).isoformat()
        path.write_text(json.dumps(archive),encoding="utf-8")
        (self.root/"fingrid-v1.json").unlink()
        result = self.save([self.sample(i) for i in range(5,485)],485)
        self.assertEqual([r["value"] for r in result[:3]],[100,75,100])
        self.assertEqual(result[2]["time"],self.sample(5)["time"])
        self.assertEqual(result[1]["retrievedAt"],(self.start+5*self.step).isoformat())
        self.assertEqual(len(result),482)
        self.assertEqual(set(result[0]),set(result[-1]))

    def test_non_wind_series_keeps_existing_limit(self):
        rows = [self.sample(i,dataset=192) for i in range(485)]
        self.assertEqual(len(self.save(rows,485)),480)

    def test_conflicting_archive_and_premature_sample_stay_missing(self):
        self.save([self.sample(0),self.sample(0,25)],1)
        sample = dict(self.sample(484),retrievedAt=(self.start+485*self.step).isoformat())
        early = dict(self.sample(2),retrievedAt=self.start.isoformat())
        rows = wind_window(self.root/"observations/fingrid",[sample,early],sample["retrievedAt"])
        self.assertEqual(rows,[sample])

    def test_inaccessible_prior_month_preserves_observed_rows(self):
        path = self.root/"observations/fingrid/2026-11.json"
        path.parent.mkdir(parents=True)
        path.write_text("invalid",encoding="utf-8")
        result = self.save([self.sample(484)],485)
        self.assertEqual(len(result),1)
        self.assertEqual(result[0]["time"],self.sample(484)["time"])
