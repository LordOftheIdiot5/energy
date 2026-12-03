import datetime as dt,sys,unittest,copy
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from equipment_port_imports_n53 import CODES,LAYOUT,parse,select_links,validate_public
def row(code,country="1220",port="1001",period="202609",value=100):
    return (code+country+port+period+"".join(f"{n:015d}" for n in [value,10,5,50,20,20,10]+[0]*7)).encode()
class TestImports(unittest.TestCase):
    def test_exact_month_and_components(self):
        d=parse([row(c) for c in CODES],dt.date(2026,9,1))
        self.assertEqual(d["selectedRows"],8)
        self.assertTrue(all(c["reportedPortValueUSD"]==100 and c["containerizedVesselValueUSD"]==20 for c in d["categories"]))
    def test_duplicate_and_invalid(self):
        for bad in ([row(c) for c in CODES]+[row("850421")],[row(c,period="202608") for c in CODES],[row(c,value=20) for c in CODES],[b"short"]):
            with self.assertRaises(ValueError):parse(bad,dt.date(2026,9,1))
    def test_discovery(self):
        a="https://www.census.gov/trade/downloads/2026/Port/im_hs6_m/PORTHS6MM2609.ZIP"
        b=a.replace("2609","2612")
        self.assertEqual(select_links(a+" "+b,dt.date(2026,12,3)),[(dt.date(2026,9,1),a)])
    def test_public_reconciliation(self):
        d={"schemaVersion":1,"retrievedAt":"2026-12-03T14:00:00+00:00","source":"https://www.census.gov/trade/downloads/2026/Port/im_hs6_m/PORTHS6MM2609.ZIP","layout":LAYOUT,"sourceSha256":"a"*64,"sourceBytes":100,"notice":"source review",**parse([row(c) for c in CODES],dt.date(2026,9,1))}
        self.assertTrue(validate_public(d))
        for key in ("origins","ports"):
            bad=copy.deepcopy(d);bad["categories"][0][key][0]["valueUSD"]+=1
            with self.assertRaises(ValueError):validate_public(bad)
        bad=copy.deepcopy(d);bad["period"]="2026-08-01"
        with self.assertRaises(ValueError):validate_public(bad)
        bad=copy.deepcopy(d);bad["selectedRows"]+=1
        with self.assertRaises(ValueError):validate_public(bad)
if __name__=="__main__":unittest.main()
