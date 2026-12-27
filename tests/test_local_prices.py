"""Ukraine's and Moldova's prices: asked for gently, whole days only, local money only."""
import json
import sys
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import local_prices as lp  # noqa: E402
from publication_policy import project_snapshot  # noqa: E402

UTC = timezone.utc
MORNING, AFTERNOON = datetime(2026, 12, 27, 5, 0, tzinfo=UTC), datetime(2026, 12, 27, 13, 0, tzinfo=UTC)
D27, D28 = date(2026, 12, 27), date(2026, 12, 28)


class Sites:
    """Both operators in their own formats. down: a host that refuses; cut: hours left out."""

    def __init__(self, days=(D27,), down=(), cut=0):
        self.days, self.down, self.cut, self.asked = days, down, cut, []

    def __call__(self, url, form=None):
        self.asked.append((url, form))
        if any(h in url for h in self.down):
            raise OSError("refused")
        if "oree" in url:
            n = lambda d: len(lp.hours("UA", d)) - self.cut
            rows = "".join(f"<tr>\n<td class=\"d\">{d:%d.%m.%Y}</td>" + "".join(f"<td>\n\t{6000 + i}.50 \t</td>" for i in range(n(d))) + "<td> </td>" * (25 - n(d)) + "</tr>"
                           for d in self.days if f"{d:%m.%Y}" == form["date"])
            return json.dumps({"caption": "x", "content": f"<table><tr><th>1</th></tr>{rows}</table>"}).encode("cp1251")
        day = next((d for d in self.days if d.isoformat() in url), None)
        rows = "" if day is None else "".join(f"<Detail>\n<Interval>{i + 1}</Interval><Price>{3000 + i}.00</Price><Date>{day}</Date></Detail>" for i in range(len(lp.hours("MD", day)) - self.cut))
        return f"<PZUData>{rows}</PZUData>".encode()


class LocalPrices(unittest.TestCase):
    def test_both_countries_on_their_own_clock(self):
        got = lp.collect(None, MORNING, Sites())
        for place, first in (("UA", 6000.5), ("MD", 3000.0)):
            day, = got[place]["days"]
            self.assertEqual((day["startUtc"], len(day["prices"]), day["prices"][0]), ("2026-12-26T22:00:00Z", 24, first))
        self.assertEqual([len(lp.hours("UA", date(2026, m, d))) for m, d in ((3, 29), (10, 25))], [23, 25])
        got = lp.collect(None, datetime(2026, 10, 25, 5, tzinfo=UTC), Sites([date(2026, 10, 25)]))
        self.assertEqual([len(got[p]["days"][0]["prices"]) for p in ("UA", "MD")], [25, 25])

    def test_the_sites_are_asked_seldom(self):
        s = Sites([D27, D28])
        first = lp.collect(None, MORNING, s)
        self.assertEqual(len(s.asked), 2)
        self.assertTrue(all(f is None or f["market"] == "DAM" for _, f in s.asked))
        lp.collect(first, MORNING + timedelta(hours=5), s)              # today is here, tomorrow is not out: no request
        self.assertEqual(len(s.asked), 2)
        second = lp.collect(first, AFTERNOON, s)
        self.assertEqual([len(second[p]["days"]) for p in ("UA", "MD")], [2, 2])
        self.assertEqual(len(s.asked), 4)
        both = Sites([D27, D28])                                        # nothing stored: Ukraine's month holds both days, Moldova has a file a day
        self.assertEqual([len(p["days"]) for p in lp.collect(None, AFTERNOON, both).values()], [2, 2])
        self.assertEqual(len(both.asked), 3)
        lp.collect(second, AFTERNOON + timedelta(minutes=30), s)
        self.assertEqual(len(s.asked), 4)
        late = Sites([D27])                                             # tomorrow is late: every third hour, not every run
        now, state = AFTERNOON, first
        for _ in range(12):
            state = lp.collect(state, now, late)
            now += timedelta(minutes=30)
        self.assertEqual(len(late.asked), 4)
        turn = Sites([date(2026, 12, 31), date(2027, 1, 1)])             # the last day of a month needs two tables
        got = lp.collect(None, datetime(2026, 12, 31, 13, tzinfo=UTC), turn)
        self.assertEqual(([d["date"] for d in got["UA"]["days"]], len(turn.asked)), (["2026-12-31", "2027-01-01"], 4))

    def test_the_published_file_is_enough_to_ask_seldom(self):
        s = Sites(down=("oree", "opem"))
        state = lp.collect(None, MORNING, s)
        state = lp.collect(lp.project(state), MORNING + timedelta(minutes=30), s)
        self.assertEqual(len(s.asked), 2)

    def test_one_site_down_leaves_the_other_and_makes_no_second_request(self):
        s = Sites([D27, D28], down=("oree",))
        got = lp.collect(None, AFTERNOON, s)
        self.assertEqual([len(got[p]["days"]) for p in ("UA", "MD")], [0, 2])
        self.assertEqual(sum("oree" in u for u, _ in s.asked), 1)

    def test_a_day_with_a_missing_hour_is_no_day(self):
        got = lp.collect(None, MORNING, Sites(cut=1))
        self.assertEqual([got[p]["days"] for p in ("UA", "MD")], [[], []])
        with self.assertRaises(ValueError):
            lp.moldova(D27, lambda u: b"<Detail><Interval>2</Interval><Price>1</Price><Date>2026-12-27</Date></Detail>")
        with self.assertRaises(ValueError):
            lp.moldova(D27, lambda u: b"<Detail><Interval>1</Interval><Price>1</Price><Date>2026-12-26</Date></Detail>")

    def test_yesterday_goes(self):
        got = lp.collect(lp.collect(None, MORNING, Sites()), MORNING + timedelta(days=1), Sites([D28]))
        self.assertEqual([d["date"] for d in got["UA"]["days"]], ["2026-12-28"])

    def test_publication(self):
        base = json.loads((Path(__file__).resolve().parents[1] / "data/energy.json").read_text(encoding="utf-8"))
        state = lp.collect(None, MORNING, Sites())
        state["UA"]["days"][0]["eur"], state["UA"]["source"] = 1, "someone else"
        doc = project_snapshot({**base, "localPrices": state})
        ua, md = doc["localPrices"]["UA"], doc["localPrices"]["MD"]
        self.assertEqual((ua["source"], ua["unit"], md["unit"]), ("JSC Market Operator (oree.com.ua)", "UAH/MWh", "MDL/MWh"))
        self.assertIn("All rights reserved", ua["licence"])
        self.assertIn("no licence", md["licence"])
        self.assertEqual(set(ua["days"][0]), {"date", "startUtc", "prices", "retrievedAt"})
        self.assertNotIn("EUR", json.dumps(doc["localPrices"]))
        self.assertFalse({"UA", "MD"} & {z["zone"] for z in doc["europe"]})
        self.assertIn("oree.com.ua", doc["publication"]["sources"]["localPrices"])
        self.assertIn("opem.md", doc["publication"]["sources"]["localPrices"])
        doc = project_snapshot(base | {"localPrices": None})
        self.assertNotIn("localPrices", doc)
        self.assertNotIn("localPrices", doc["publication"]["sources"])


if __name__ == "__main__":
    unittest.main()
