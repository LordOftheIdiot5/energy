"""Offline fixtures only; no source calls, publication or scheduling."""
import sys, unittest
from pathlib import Path
from urllib.error import HTTPError
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from nordic_observations import collect_fingrid_rows, FG_IDS
from fingrid_profile import NAMES

class ExpandedCollectorTests(unittest.TestCase):
    stamp="2026-12-14T01:17:32+00:00"
    def run_profile(self,profile,fail=None):
        calls=[];delays=[]
        def get(url,key):
            i=int(url.split("/datasets/")[1].split("/")[0]);calls.append(i)
            if i==fail:raise HTTPError(url,429,"quota",None,None)
            return {"data":[{"datasetId":i,"startTime":"2026-12-14T01:12:00Z","endTime":"2026-12-14T01:15:00Z","value":-5 if i in (187,194) else 0}]}
        rows=collect_fingrid_rows("fixture",get,profile=profile,stamp=self.stamp,pause=delays.append)
        return rows,calls,delays
    def test_default_core(self):
        rows,calls,delays=self.run_profile("core")
        self.assertEqual(calls,list(FG_IDS));self.assertEqual(len(rows),4)
        self.assertEqual(delays,[2.1]*4)
    def test_expansion(self):
        rows,calls,delays=self.run_profile("expanded")
        self.assertEqual(calls,list(NAMES));self.assertEqual(len(rows),8)
        self.assertEqual(delays,[2.1]*8)
        self.assertEqual([r["value"] for r in rows if r["datasetId"] in (187,194)],[-5,-5])
    def test_quota_abort(self):
        with self.assertRaises(HTTPError):self.run_profile("expanded",188)

if __name__=="__main__":unittest.main()
