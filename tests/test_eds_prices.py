import json,sys,unittest
from datetime import date,timedelta
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import eds_prices as e
from delivery_prices import bounds
from price_rights import eds_permitted
DAY=date(2026,12,13)
def fixture(day=DAY,zone="SE3",step=900):
    a,b=bounds(day);n=int((b-a).total_seconds()//step)
    return {"total":n,"dataset":"DayAheadPrices","records":[{"TimeUTC":(a+timedelta(seconds=i*step)).strftime("%Y-%m-%dT%H:%M:%S"),"PriceArea":zone,"DayAheadPriceEUR":100+i*0.5} for i in range(n)]}
class EDSPrices(unittest.TestCase):
    def test_url_is_bounded_and_allowlisted(self):
        u=e.url(DAY);p=urlsplit(u);q=parse_qs(p.query)
        self.assertEqual((p.scheme,p.netloc,p.path),("https","api.energidataservice.dk","/dataset/DayAheadPrices"))
        self.assertEqual(q["start"],["2026-12-12T23:00"]);self.assertEqual(q["end"],["2026-12-13T23:00"]);self.assertEqual(q["timezone"],["UTC"])
        self.assertEqual(json.loads(q["filter"][0]),{"PriceArea":["DE","DK1","DK2","NO2","SE3","SE4"]})
        with self.assertRaises(ValueError):e.arrays(fixture(),"FR")
    def test_one_answer_holds_every_area(self):
        both=fixture();both["records"]+=[{**r,"DayAheadPriceEUR":7} for r in fixture(zone="DE")["records"]]
        self.assertEqual(e.delivery_row(both,"SE3","x","SE",DAY,"u","t")["cents"][0],10.0)
        self.assertEqual(set(e.delivery_row(both,"DE-LU","x","DE",DAY,"u","t")["cents"]),{0.7})
    def test_complete_day_row_shape(self):
        u=e.url(DAY);r=e.delivery_row(fixture(),"SE3","Central Sweden","SE",DAY,u,"2026-12-13T08:00:00+00:00")
        self.assertEqual((r["points"],r["intervalSeconds"],r["complete"],r["marketType"],r["unit"]),(96,900,True,"day_ahead","eurocent/kWh"))
        self.assertEqual(r["cents"][0],10.0);self.assertEqual(r["startsUtc"][0],"2026-12-12T23:00:00+00:00")
        self.assertTrue(eds_permitted(r["zone"],r["licenseInfo"],r["sourceUrl"]))
        self.assertIn("Source: Energinet",r["licenseInfo"])
    def test_dst_days_and_hourly(self):
        for day,n in ((date(2026,3,29),92),(date(2026,10,25),100)):
            self.assertEqual(e.delivery_row(fixture(day),"SE3","x","SE",day,"u","t")["points"],n)
        self.assertEqual(e.delivery_row(fixture(step=3600),"SE3","x","SE",DAY,"u","t")["points"],24)
    def test_rejects_bad_input(self):
        cases=[]
        d=fixture();d["records"].pop(10);cases.append(d)
        d=fixture();d["records"].append(dict(d["records"][3]));cases.append(d)
        d=fixture();d["records"][5]["PriceArea"]="SE4";cases.append(d)
        d=fixture();d["records"][5]["DayAheadPriceEUR"]=None;cases.append(d)
        d=fixture();d["records"][5]["DayAheadPriceEUR"]=float("nan");cases.append(d)
        d=fixture();d["records"][5]["TimeUTC"]="2026-12-13T01:15:00Z";cases.append(d)
        d=fixture();d["dataset"]="Elspotprices";cases.append(d)
        d=fixture();d["records"]=d["records"][:48];cases.append(d)
        cases.append({"dataset":"DayAheadPrices","records":[]})
        for d in cases:
            with self.assertRaises(ValueError):e.delivery_row(d,"SE3","x","SE",DAY,"u","t")
if __name__=="__main__":unittest.main()
