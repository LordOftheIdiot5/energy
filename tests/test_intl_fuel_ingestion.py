import hashlib,sqlite3,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'))
from intl_fuel_ingestion import ingest_france
class IngestTests(unittest.TestCase):
    def setUp(self):
        self.c=sqlite3.connect(':memory:');self.c.execute('PRAGMA foreign_keys=ON');self.c.executescript((ROOT/'workers/nordl-market-data/fuel-international-pilot.sql').read_text())
        self.blob=b'synthetic';self.d=dict(source_sha256=hashlib.sha256(self.blob).hexdigest(),retrieved_at='2025-01-02T00:00:00Z',stations=[dict(station_id='FR:1',country='FR',latitude=48,longitude=2,city='Paris',postal_code='75000',address='Fixture')],observations=[dict(station_id='FR:1',fuel='diesel',reported_at='2025-01-01T00:00:00Z',currency='EUR',price_eur_litre=1.5)])
    def tearDown(self):self.c.close()
    def allow(self):
        self.c.execute('UPDATE intl_fuel_sources SET collection_allowed=1,retention_allowed=1');self.c.commit()
    def run_import(self):return ingest_france(self.c,self.d,self.blob,'fixture/archive')
    def count(self):return self.c.execute('SELECT count(*) FROM intl_fuel_observations').fetchone()[0]
    def test_denied(self):
        with self.assertRaises(PermissionError):self.run_import()
        self.assertEqual(self.count(),0)
    def test_idempotent(self):
        self.allow();self.assertEqual(self.run_import(),1);self.assertEqual(self.run_import(),0);self.assertEqual(self.count(),1)
    def test_conflict(self):
        self.allow();self.run_import();self.d['observations'][0]['price_eur_litre']=2
        with self.assertRaises(ValueError):self.run_import()
        self.assertEqual(self.c.execute('SELECT price_microunits FROM intl_fuel_observations').fetchone()[0],1500000)
    def test_rollback(self):
        self.allow();self.d['observations'].append(dict(self.d['observations'][0],station_id='FR:missing'))
        with self.assertRaises(sqlite3.IntegrityError):self.run_import()
        self.assertEqual(self.count(),0);self.assertEqual(self.c.execute('SELECT count(*) FROM intl_fuel_archives').fetchone()[0],0)
    def test_digest(self):
        self.allow();self.d['source_sha256']='0'*64
        with self.assertRaises(ValueError):self.run_import()
