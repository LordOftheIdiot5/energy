import unittest
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from datetime import datetime, timedelta
from fingrid_profile import NAMES
from fingrid_projection import project, revision, LICENCE

END = "2026-12-14T01:15:00+00:00"
AT = "2026-12-14T01:17:32+00:00"
TIME = "2026-12-14T01:12:00+00:00"


def row(i, value, known=AT, time=TIME, end=END):
    raw = dict(id=str(i), datasetId=i, name=NAMES[i], unit="MW", time=time, endTime=end, value=value)
    return dict(raw, revision=revision(raw), firstRetrievedAt=known)


def archive(rows):
    return dict(schema_version=1, provider="fingrid", license=LICENCE, attribution="Fingrid / data.fingrid.fi", month="2026-12", rows=rows)


def view(rows, known=AT, end=END):
    p = project([archive(rows)], interval_end=end, known_at=known)
    return p, {f["datasetId"]: f for f in p["feeds"]}


class ProjectionTests(unittest.TestCase):
    def test_retained_source_rows(self):
        values = {192: (11094.9, "53292566748ed615593544c36a0aa4b5490fa32a12c47540fc3f4ff0923898b1"),
                  193: (11233.9, "8c6bee43e7ebab129185bfcfaff05435403adc453b75ac5cd0ec23506071a43d"),
                  181: (2994.63, "df7c5d29e0d1ef74d512059ac5932ad54e8af8a7d498e8d49a194c4b09390b83"),
                  191: (1451.94, "64bbe553b3feca63a8a9ede070e1bfdc4c2113e2a006ff94b793cbd7fa24e5e8")}
        rows = [dict(row(i,v), revision=digest) for i,(v,digest) in values.items()]
        p, f = view(rows)
        self.assertEqual(len(f),8)
        self.assertFalse(p["publicAuthorized"] or p["aggregateAuthorized"])
        for i,(v,_) in values.items(): self.assertEqual(f[i]["value"],v)
        for i in (188,194,187,183): self.assertIsNone(f[i]["value"])
        self.assertEqual(f[193]["kind"],"operator_calculated")
    def test_two_cycles_and_revision_cutoff(self):
        a=row(192,100); b=row(192,105,"2026-12-14T01:22:00+00:00")
        self.assertEqual(view([a,b])[1][192]["value"],100)
        self.assertEqual(view([a,b],b["firstRetrievedAt"])[1][192]["value"],105)
        self.assertEqual(view([b,a,a],b["firstRetrievedAt"]),view([a,b],b["firstRetrievedAt"]))
    def test_zero_signed_and_missing(self):
        _,f=view([row(187,-30),row(194,-100),row(183,0)])
        self.assertEqual([f[i]["value"] for i in (187,194,183)],[-30,-100,0])
        self.assertIsNone(f[188]["value"])
        self.assertEqual(f[183]["coverage"],1)
        self.assertEqual(len(f[183]["points"]),480)
    def test_no_forward_fill(self):
        _,f=view([row(192,100)],"2026-12-14T01:21:00+00:00","2026-12-14T01:18:00+00:00")
        self.assertIsNone(f[192]["value"])
        self.assertEqual(f[192]["points"][-2]["value"],100)
    def test_stale(self):
        _,f=view([row(192,100)],"2026-12-14T02:31:00+00:00")
        self.assertEqual(f[192]["status"],"stale")
        self.assertIsNone(f[192]["value"])
    def test_corruption_and_conflict(self):
        a=row(192,100)
        for rows in ([dict(a,value=101)],[a,row(192,101)],[dict(a,firstRetrievedAt=TIME)],[a,dict(a,firstRetrievedAt="2026-12-14T01:22:00+00:00")]):
            with self.assertRaises(ValueError): view(rows)
    def test_uncompleted_cutoff(self):
        with self.assertRaises(ValueError): view([],TIME)


if __name__ == "__main__": unittest.main()
