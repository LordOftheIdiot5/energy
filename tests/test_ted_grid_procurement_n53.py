import datetime as dt,sys,unittest,copy
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from ted_grid_procurement_n53 import normalize,project_public,validate_public,API,DOC,CPV
class TestTED(unittest.TestCase):
 def setUp(self):
  self.start=dt.date(2026,11,1);self.end=dt.date(2026,11,30)
  self.row={"publication-number":"123456-2026","publication-date":"20261122","notice-type":"can-standard","notice-title":{"eng":"Transformer supply","deu":"Transformatoren"},"buyer-name":{"eng":["Utility"]},"buyer-country":["DEU"],"winner-name":{"eng":["Supplier A","Supplier B"]},"winner-country":["DEU","SWE"],"classification-cpv":["31171000","99999999"]}
 def run_row(self,row):return normalize({"totalNoticeCount":2,"notices":[row]},self.start,self.end)
 def test_award_notice_scope(self):
  d=self.run_row(self.row);r=d["rows"][0]
  self.assertTrue(d["truncated"]);self.assertEqual(r["title"],"Transformer supply");self.assertEqual(r["matchedCpv"],["31171000"]);self.assertEqual(len(r["reportedWinnerNames"]),2);self.assertNotIn("value",r)
 def test_tender_not_award(self):
  row=dict(self.row,**{"notice-type":"cn-standard"})
  self.assertEqual(self.run_row(row)["rows"][0]["reportedWinnerNames"],[])
 def test_invalid(self):
  for key,val in [("publication-number","bad"),("publication-date","20261030"),("notice-type","can-modif")]:
   with self.assertRaises(ValueError):self.run_row(dict(self.row,**{key:val}))
  with self.assertRaises(ValueError):normalize({"totalNoticeCount":2,"notices":[self.row,self.row]},self.start,self.end)
 def test_hierarchical_search_exclusion(self):
  d=self.run_row(dict(self.row,**{"classification-cpv":["31214520"]}))
  self.assertEqual(d["excludedUnverifiedCpv"],1);self.assertEqual(d["reviewedNotices"],0);self.assertEqual(d["returnedNotices"],1)
 def test_public_projection(self):
  raw=normalize({"totalNoticeCount":1,"notices":[self.row]},self.start,self.end)
  d=project_public({"schemaVersion":1,"retrievedAt":"2026-12-03T14:00:00+00:00","source":API,"documentation":DOC,"windowStart":self.start.isoformat(),"windowEnd":self.end.isoformat(),"codes":CPV,**raw})
  self.assertTrue(validate_public(d))
  self.assertNotIn("title",d["rows"][0]);self.assertNotIn("reportedWinnerNames",d["rows"][0]);self.assertNotIn("buyerNames",d["rows"][0])
  for key,val in [("source","https://example.com"),("returnedNotices",2),("reviewedNotices",0)]:
   bad=copy.deepcopy(d);bad[key]=val
   with self.assertRaises(ValueError):validate_public(bad)
  bad=copy.deepcopy(d);bad["rows"][0]["buyerNames"]=["test"]
  with self.assertRaises(ValueError):validate_public(bad)
if __name__=="__main__":unittest.main()
