"""CE20: the EEX auction workbook parser and batch signer (scripts/eex_carbon_push.py)."""
import datetime as dt
import hashlib
import importlib.util
import io
import json
import pathlib
import unittest
import urllib.error
import zipfile

import openpyxl

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("eex_carbon_push", ROOT / "scripts" / "eex_carbon_push.py")
eex = importlib.util.module_from_spec(spec)
spec.loader.exec_module(eex)

HEADER = [None, "Date", "Time", "Auction Name", "Contract", "Status", "Auction Price €/tCO2", "Minimum Bid €/tCO2",
          "Auction Volume tCO2", "Total Amount of Bids", "Cover Ratio", "Total Revenue €"]


def workbook(rows):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append([None, None, None, "Public"])
    ws.append([None, "More information"])
    ws.append([None, "References", None, None, None, None, "Prices"])
    ws.append(HEADER)
    for r in rows:
        ws.append(r)
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def auction(day, contract="T3PA", status="successful", price=80.86):
    d = dt.datetime(2026, 12, day)
    return [None, d, d.replace(hour=11), "Auction 4. Period CAP3 EU", contract, status, price, 50.0, 2845500.0, 3537500.0, 1.24, 230087130.0]


class ParseTests(unittest.TestCase):
    def test_rows_in_batch_format(self):
        raw = workbook([auction(14), auction(11, status="cancelled", price=None), auction(10, contract="EAA3"), auction(9, contract="T4XX")])
        rows = eex.parse(raw, "report-2026.xlsx")
        self.assertEqual([r["id"] for r in rows], ["2026-12-14|T3PA|Auction 4. Period CAP3 EU", "2026-12-11|T3PA|Auction 4. Period CAP3 EU",
                                                   "2026-12-10|EAA3|Auction 4. Period CAP3 EU"])
        r = rows[0]
        self.assertEqual(r["sha256"], hashlib.sha256(raw).hexdigest())
        self.assertEqual((r["date"], r["price"], r["volume"], r["cover_ratio"], r["revenue"], r["row"]), ("2026-12-14", 80.86, 2845500, 1.24, 230087130.0, 5))
        self.assertIsNone(rows[1]["price"])
        self.assertTrue(r["time_raw"].startswith("2026-12-14T11:00"))

    def test_fails_closed(self):
        with self.assertRaises(ValueError):
            eex.parse(workbook([auction(14), auction(14)]), "dup.xlsx")
        wb = openpyxl.Workbook()
        wb.active.append(["nothing"])
        out = io.BytesIO()
        wb.save(out)
        with self.assertRaises(ValueError):
            eex.parse(out.getvalue(), "empty.xlsx")

    def test_batches_are_signed_and_bounded(self):
        rows = [{"id": str(i), "pad": "x" * 900} for i in range(450)]
        out = eex.batches(rows)
        self.assertEqual(sum(len(json.loads(b)) for b, _ in out), 450)
        for b, h in out:
            self.assertLessEqual(len(json.loads(b)), 200)
            self.assertLessEqual(len(b), eex.MAX_BYTES)
            self.assertEqual(h, hashlib.sha256(b).hexdigest())

    def test_current_year_file_then_archive(self):
        cur, old = workbook([auction(14)]), workbook([auction(3)])
        z = io.BytesIO()
        with zipfile.ZipFile(z, "w") as f:
            f.writestr("emission-spot-primary-market-auction-report-2012-2025-data/emission-spot-primary-market-auction-report-2025-data.xlsx", old)
        calls = []

        def fetcher(url):
            calls.append(url)
            if url == eex.CURRENT.format(y=2026):
                return cur
            if url == eex.ARCHIVE:
                return z.getvalue()
            raise urllib.error.HTTPError(url, 404, "Not Found", {}, None)

        got = list(eex.workbooks([2025, 2026], fetcher))
        self.assertEqual([(y, raw, src) for y, raw, src in got], [
            (2025, old, "emission-spot-primary-market-auction-report-2025-data.xlsx"),
            (2026, cur, "emission-spot-primary-market-auction-report-2026-data.xlsx")])
        self.assertEqual(calls.count(eex.ARCHIVE), 1)


if __name__ == "__main__":
    unittest.main()
