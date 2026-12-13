import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from osm_datacentres import record,classified
class TestOSMPilot(unittest.TestCase):
    def test_only_explicit_named_tags(self):
        self.assertFalse(classified({"name":"Data centre"}))
        self.assertIsNone(record("node",1,{"telecom":"data_center"},1,2))
        self.assertIsNone(record("node",1,{"telecom":"data_center","name":"Example"},float("nan"),2))
        r=record("way",5,{"telecom":"data_center","name":"Example","contact:phone":"private","operator":"Example operator"},1,2)
        self.assertEqual(r["id"],"osm:way:5");self.assertEqual(r["geometry"],[1,2]);self.assertNotIn("contact:phone",r);self.assertNotIn("operator",r)

class TestProviderFallback(unittest.TestCase):
    """7 Dec 2026: Geofabrik refused connections (curl 7) and the weekly archive failed."""
    def collect_with(self,codes):
        import json,subprocess,tempfile
        import osm_datacentres as dc
        calls=[]
        def runner(args,check):
            calls.append(args[-1]);code=codes[min(len(calls),len(codes))-1]
            if code==0:
                Path(args[args.index("--output")+1]).write_bytes(b"x"*2048)
                Path(args[args.index("--dump-header")+1]).write_text("Last-Modified: test")
            return subprocess.CompletedProcess(args,code)
        row=dc.record("node",1,{"telecom":"data_center","name":"Example"},-21.9,64.1)
        real=dc.extract;dc.extract=lambda p:([row],0)
        try:
            with tempfile.TemporaryDirectory() as tmp:
                dc.collect("IS",Path(tmp),run=runner)
                return calls,json.loads((Path(tmp)/"is-datacentres.json").read_text(encoding="utf-8"))
        finally:dc.extract=real
    def test_geofabrik_outage_uses_approved_fallback(self):
        import json,tempfile
        from osm_extract_sources import SOURCES
        from osm_publication import validate
        calls,doc=self.collect_with([7,7,0])
        self.assertEqual(calls,[SOURCES["IS"][0][1]]*2+[SOURCES["IS"][1][1]])
        self.assertEqual(doc["source"],SOURCES["IS"][1][1])
        self.assertIn("BBBike regional extract",doc["attribution"])
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/"is-datacentres.json";f.write_text(json.dumps(doc),encoding="utf-8")
            self.assertEqual(validate(f,"IS")["source"],SOURCES["IS"][1][1])
            for bad in ({"source":"https://example.com/iceland.osm.pbf"},{"attribution":doc["attribution"].replace("BBBike","Geofabrik")}):
                f.write_text(json.dumps(dict(doc,**bad)),encoding="utf-8")
                with self.assertRaises(ValueError):validate(f,"IS")
    def test_geofabrik_still_primary(self):
        import osm_datacentres as dc
        calls,doc=self.collect_with([0])
        self.assertEqual(len(calls),1)
        self.assertEqual(doc["attribution"],dc.ATTRIBUTION)
    def test_access_denial_never_falls_back(self):
        with self.assertRaises(RuntimeError):self.collect_with([22])
