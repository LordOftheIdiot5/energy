"""No network: every answer here is made up in the shape the sources use."""
import gzip, io, json, os, sys, tempfile, unittest
from datetime import date, datetime, timedelta, timezone
from email.message import Message
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import earlier_years as e
import energinet_energy as dk

NOW = datetime(2026, 12, 24, 12, tzinfo=timezone.utc)
nosleep = lambda s: None


def write(root, path, rows):
    p = root / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps({"rows": rows}), encoding="utf-8")


def hours(start, end, step=3600):
    """UTC starts of every interval from one Danish midnight to another."""
    a, b = (datetime.combine(date.fromisoformat(d), datetime.min.time(), dk.ZONE).astimezone(timezone.utc) for d in (start, end))
    while a < b:
        yield a
        a += timedelta(seconds=step)


def query(url):
    return {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}


class Prices(unittest.TestCase):
    def answer(self, url, headers=None):
        q, name = query(url), urlsplit(url).path.split("/")[-1]
        stamp, price = ("HourUTC", "SpotPriceEUR") if name == "Elspotprices" else ("TimeUTC", "DayAheadPriceEUR")
        records = [{stamp: t.strftime("%Y-%m-%dT%H:%M:%S"), "PriceArea": a, price: 50.0} for t in hours(q["start"], q["end"], 3600 if name == "Elspotprices" else 900) for a in ("DE", "NO2")]
        return {"dataset": name, "total": len(records), "records": records}

    def root(self, tmp, price=50.0):
        write(Path(tmp), "data/archive/day-ahead/2026-11.json", [{"zone": "DE-LU", "delivery_date": "2026-11-21", "prices": [price] * 96}])
        return Path(tmp)

    def test_all_years_and_the_names_we_use(self):
        with tempfile.TemporaryDirectory() as tmp:
            detail, daily = e.prices(self.root(tmp), True, NOW, self.answer, nosleep)
        self.assertEqual(sorted(daily), ["DE-LU", "NO2"])
        s = e.series(daily["NO2"])
        self.assertEqual((s["start"], s["end"], s["missing"]), ("2015-01-01", "2026-11-30", 0))
        self.assertEqual(len(detail), 13)

    def test_a_difference_from_our_own_days_stops_it_after_one_call(self):
        calls = []
        with tempfile.TemporaryDirectory() as tmp, self.assertRaises(ValueError):
            e.prices(self.root(tmp, 80.0), True, NOW, lambda u, h=None: calls.append(u) or self.answer(u), nosleep)
        self.assertEqual(len(calls), 1)

    def test_clock_change_days_have_23_and_25_hours(self):
        self.assertEqual([e.day_hours(date.fromisoformat(d)) for d in ("2016-03-27", "2016-10-30", "2016-06-01")], [23, 25, 24])
        rows = {("NO2", t.strftime("%Y-%m-%dT%H:%M:%S")): 1.0 for t in hours("2016-10-30", "2016-10-31")}
        self.assertEqual((len(rows), e.price_days(rows, 1)), (25, {("NO2", "2016-10-30"): 1.0}))

    def test_a_missing_hour_leaves_the_day_empty(self):
        rows = {("NO2", t.strftime("%Y-%m-%dT%H:%M:%S")): 1.0 for t in list(hours("2016-06-01", "2016-06-02"))[1:]}
        self.assertEqual(e.price_days(rows, 1), {("NO2", "2016-06-01"): None})

    def test_doubled_future_and_cut_answers_are_refused(self):
        ok = self.answer(e.EDS + "Elspotprices?start=2016-06-01&end=2016-06-02")
        span = "Elspotprices", date(2016, 6, 1), date(2016, 6, 2)
        self.assertEqual(len(e.price_rows(ok, *span, date(2026, 12, 25))), 48)
        for bad in ({**ok, "records": ok["records"] + ok["records"][:1], "total": 49}, {**ok, "total": 60}):
            with self.assertRaises(ValueError):
                e.price_rows(bad, *span, date(2026, 12, 25))
        with self.assertRaises(ValueError):
            e.price_rows(ok, *span, date(2016, 5, 31))


class Gas(unittest.TestCase):
    def answer(self, url, headers=None):
        page = int(query(url)["page"])
        first = date(2026, 12, 23) - timedelta(days=2 * (page - 1))
        rows = [{"gasDayStart": (first - timedelta(days=i)).isoformat(), "full": "60.04", "gasInStorage": "700.5", "injection": "-"} for i in range(2)]
        return {"last_page": 3, "total": 6, "data": rows}

    def run_gas(self, held, full=True):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {"GIE_API_KEY": "test"}):
            write(Path(tmp), "data/archive/gas-storage/2026-12.json", [{"code": "EU", "date": "2026-12-23", "fullPct": held}])
            return e.gas(Path(tmp), full, NOW, self.answer, nosleep)

    def test_every_page_and_missing_stays_empty(self):
        detail, daily = self.run_gas(60.0)
        self.assertEqual((len(detail), len(daily["EU percent"])), (18, 6))
        self.assertEqual(detail["gas-storage-EU.json"]["rows"][0][:5], ["2026-12-18", 60.04, 700.5, None, None])

    def test_other_figures_than_ours_are_refused(self):
        with self.assertRaises(ValueError):
            self.run_gas(70.0)

    def test_impossible_figures_are_refused(self):
        for row in ({"gasDayStart": "2026-12-01", "full": "140"}, {"gasDayStart": "2027-01-01", "full": "50"}):
            with self.assertRaises(ValueError):
                e.gas_page({"data": [row]}, date(2026, 12, 24))


class Denmark(unittest.TestCase):
    def answer(self, url, headers=None, value=10.0):
        q = query(url)
        records = [{"PriceArea": a, "TimeUTC": t.strftime("%Y-%m-%dT%H:%M:%S"), "TimeDK": t.astimezone(dk.ZONE).strftime("%Y-%m-%dT%H:%M:%S"), "Version": "Final", **{f: value for f in dk.FIELDS}}
                   for t in hours(q["start"], q["end"]) for a in ("DK1", "DK2")]
        return {"dataset": "GenerationProdTypeExchange", "total": len(records), "records": records}

    def root(self, tmp, value=10.0):
        write(Path(tmp), "data/energinet-history/2016-08.json", dk.normalize(self.answer("x?start=2016-08-01&end=2016-09-01", value=value), NOW))
        return Path(tmp)

    def test_the_sample_crosses_from_our_days_into_the_gap(self):
        with tempfile.TemporaryDirectory() as tmp:
            detail, daily = e.denmark(self.root(tmp), False, NOW, self.answer, nosleep)
        self.assertEqual(daily["HydroPower"], {f"2016-{d}": 480 for d in ("08-29", "08-30", "08-31", "09-01", "09-02")})
        self.assertEqual(len(detail["denmark-production-2016.json"]["rows"]), 240)

    def test_other_figures_than_ours_are_refused(self):
        with tempfile.TemporaryDirectory() as tmp, self.assertRaises(ValueError):
            e.denmark(self.root(tmp, 11.0), False, NOW, self.answer, nosleep)

    def test_a_missing_hour_leaves_the_day_empty(self):
        rows = dk.normalize(self.answer("x?start=2016-09-01&end=2016-09-02"), NOW)
        self.assertEqual(e.denmark_days(rows[1:])["Biogas"], {"2016-09-01": None})


class Running(unittest.TestCase):
    def refuse(self, body=b"try again in 171 seconds", code=429):
        def opener(request, timeout):
            raise HTTPError(request.full_url, code, "no", Message(), io.BytesIO(body))
        return opener

    def test_waits_as_long_as_asked_and_gives_up_after_three(self):
        waits = []
        with self.assertRaises(e.Refused):
            e.get("https://example.test/", sleep=waits.append, opener=self.refuse())
        self.assertEqual(waits, [176, 176])

    def test_answers_are_kept_without_the_key(self):
        with tempfile.TemporaryDirectory() as tmp:
            read = e.keeping(Path(tmp) / "answers", lambda url, headers: {"n": 1})
            self.assertEqual([read("https://example.test/", {"x-key": "secret"}) for _ in range(2)], [{"n": 1}] * 2)
            files = sorted((Path(tmp) / "answers").iterdir())
            self.assertEqual((len(files), json.loads(gzip.decompress(files[0].read_bytes()))), (2, {"url": "https://example.test/", "answer": {"n": 1}}))

    def test_a_wrong_key_is_not_tried_again(self):
        with self.assertRaises(ValueError) as caught:
            e.get("https://example.test/", {"x-key": "secret"}, sleep=self.fail, opener=self.refuse(code=401))
        self.assertNotIn("secret", str(caught.exception))

    def test_only_the_github_job_may_ask_the_sources(self):
        with mock.patch.dict(os.environ, {"GITHUB_ACTIONS": ""}), mock.patch.object(sys, "argv", ["x", "gas", "--out", "x"]), self.assertRaises(SystemExit):
            e.main()

    def test_files_and_a_sample_is_never_published(self):
        with tempfile.TemporaryDirectory() as tmp:
            out, target = Path(tmp) / "out", Path(tmp) / "daily.json"
            e.save(out, "gas", {"a.json": {"rows": [[1]]}}, {"EU percent": {"2026-01-01": 50.0, "2026-01-03": 51.0}}, True, NOW)
            self.assertEqual(json.loads(gzip.decompress((out / "detail/a.json.gz").read_bytes()))["source"], "GIE AGSI")
            e.join(out, target, "tag")
            doc = json.loads(target.read_text(encoding="utf-8"))["sources"]["gas"]
            self.assertEqual((doc["series"]["EU percent"]["values"], doc["series"]["EU percent"]["missing"], doc["detailRelease"]), ([50.0, None, 51.0], 1, "tag"))
            e.save(out, "gas", {}, {"EU percent": {"2026-01-01": 50.0}}, False, NOW)
            with self.assertRaises(ValueError):
                e.join(out, target, "tag")


if __name__ == "__main__":
    unittest.main()
