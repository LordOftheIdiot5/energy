import hashlib,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from intl_fuel_batches import batches
class BatchTests(unittest.TestCase):
    def test_bounded(self):
        raw=b'fixture'; d={'sha256':hashlib.sha256(raw).hexdigest(),'observations':[{'date':str(i)} for i in range(201)]}
        self.assertEqual([len(b['observations']) for b in batches('EU-WOB',d,raw,'2026-12-18T00:00:00+00:00')],[100,100,1])
    def test_digest(self):
        with self.assertRaises(ValueError):list(batches('EU-WOB',{'sha256':'wrong'},b'x','2026-12-18T00:00:00+00:00'))
    def test_station_subset(self):
        raw=b'x';d={'source_sha256':hashlib.sha256(raw).hexdigest(),'stations':[{'station_id':'FR:1'},{'station_id':'FR:2'}],'observations':[{'station_id':'FR:2'}]}
        self.assertEqual(list(batches('FR-GOV',d,raw,'2026-12-18T00:00:00+00:00'))[0]['stations'],[{'station_id':'FR:2'}])
