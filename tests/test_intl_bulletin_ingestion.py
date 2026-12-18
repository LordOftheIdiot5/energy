import hashlib,sqlite3,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'))
from intl_fuel_ingestion import ingest_bulletin
class BulletinIngestTests(unittest.TestCase):
    def setUp(self):
        self.c=sqlite3.connect(':memory:');self.c.execute('PRAGMA foreign_keys=ON')
        for name in ('fuel-international-pilot.sql','fuel-benchmarks-pilot.sql'):self.c.executescript((ROOT/'workers/nordl-market-data'/name).read_text())
        self.blob=b'synthetic workbook';self.d=dict(sha256=hashlib.sha256(self.blob).hexdigest(),observations=[dict(region='FR',fuel='diesel',date='2025-01-06',tax_basis='inclusive',currency='EUR',unit='litre',price=1.5)])
    def tearDown(self):self.c.close()
    def allow(self):self.c.execute("UPDATE intl_fuel_sources SET collection_allowed=1,retention_allowed=1 WHERE source_id='EU-WOB'");self.c.commit()
    def run_import(self):return ingest_bulletin(self.c,self.d,self.blob,'fixture/workbook','2025-01-07T00:00:00+00:00')
    def test_denied(self):
        with self.assertRaises(PermissionError):self.run_import()
    def test_duplicate_and_tax_basis(self):
        self.allow();self.d['observations'].append(dict(self.d['observations'][0],tax_basis='exclusive',price=0.8));self.assertEqual(self.run_import(),2);self.assertEqual(self.run_import(),0)
    def test_conflict(self):
        self.allow();self.run_import();self.d['observations'][0]['price']=2
        with self.assertRaises(ValueError):self.run_import()
    def test_rollback(self):
        self.allow();self.d['observations'].append(dict(self.d['observations'][0],date='2026-01-01'))
        with self.assertRaises(ValueError):self.run_import()
        self.assertEqual(self.c.execute('SELECT count(*) FROM intl_fuel_benchmarks').fetchone()[0],0)
