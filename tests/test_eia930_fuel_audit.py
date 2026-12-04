import csv,io,sys,unittest
from datetime import datetime,timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import eia930_us_grid as e
from test_eia930_us_grid import fixture,NOW
class FuelAudit(unittest.TestCase):
    def extended(self):
        r=csv.DictReader(io.StringIO(fixture().decode()))
        fields=["Net Generation (MW) from Wind","Net Generation (MW) from Solar","Net Generation (MW) from Wind with Storage","Net Generation (MW) from Wind (Adjusted)"]
        f=io.StringIO();w=csv.DictWriter(f,fieldnames=r.fieldnames+fields);w.writeheader()
        for i,row in enumerate(r):w.writerow(dict(row,**dict(zip(fields,["10","0" if i%2 else "", "-3", "100"]))))
        return f.getvalue().encode(),fields
    def test_exact_columns_no_sum(self):
        raw,fields=self.extended()
        d=e.summarize(raw,NOW,e.url_for(NOW.date()))
        a=e.fuel_audit(raw,d)
        self.assertEqual(a["columns"],fields)
        self.assertEqual(a["sourceSha256"],d["sourceSha256"])
        x=a["authorities"][0]["fields"]
        self.assertEqual([r["reportedHours"] for r in x],[24,12,24,24])
        self.assertEqual(x[1]["zeroHours"],12)
        self.assertEqual(x[2]["negativeHours"],24)
        self.assertNotIn("hourly",a)
    def test_missing_columns(self):
        raw=fixture();d=e.summarize(raw,NOW,e.url_for(NOW.date()))
        with self.assertRaises(ValueError):e.fuel_audit(raw,d)
if __name__=="__main__":unittest.main()
