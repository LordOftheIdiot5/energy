import sqlite3,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'scripts'))
from intl_fuel_queries import benchmark_history
class QueryTests(unittest.TestCase):
    def setUp(self):
        self.c=sqlite3.connect(':memory:')
        for n in ('fuel-international-pilot.sql','fuel-benchmarks-pilot.sql'):self.c.executescript((ROOT/'workers/nordl-market-data'/n).read_text())
        for day in ('2025-01-06','2025-01-13'):
            for basis in ('inclusive','exclusive'):
                self.c.execute('INSERT INTO intl_fuel_benchmarks VALUES (?,?,?,?,?,?,?,?,?)',('EU-WOB','FR','diesel',day,basis,'EUR','litre',1500000 if basis=='inclusive' else 800000,'0'*64))
    def tearDown(self):self.c.close()
    def query(self,**kw):return benchmark_history(self.c,'FR','diesel','2025-01-01','2025-02-01',**kw)
    def allow(self):self.c.execute("UPDATE intl_fuel_sources SET publication_allowed=1 WHERE source_id='EU-WOB'")
    def test_denied(self):
        with self.assertRaises(PermissionError):self.query()
    def test_tax_basis(self):
        self.allow();self.assertEqual([x['price'] for x in self.query(tax_basis='exclusive')],[0.8,0.8])
    def test_limit(self):
        self.allow();self.assertEqual(self.query(limit=1)[0]['date'],'2025-01-13')
        with self.assertRaises(ValueError):self.query(limit=521)

class StationTests(unittest.TestCase):
    def test_latest_per_station(self):
        from intl_fuel_queries import station_summary
        c=sqlite3.connect(':memory:')
        try:
            c.executescript((ROOT/'workers/nordl-market-data/fuel-international-pilot.sql').read_text())
            for sid,day,p in [('FR:1','01',1000000),('FR:1','02',2000000),('FR:2','02',3000000)]:
                c.execute('INSERT INTO intl_fuel_observations VALUES (?,?,?,?,?,?,?)',('FR-GOV',sid,'diesel',f'2025-01-{day}T12:00:00+00:00','EUR',p,'0'*64))
            args=(c,'diesel','2025-01-01T00:00:00+00:00','2025-01-03T00:00:00+00:00')
            with self.assertRaises(PermissionError):station_summary(*args)
            c.execute("UPDATE intl_fuel_sources SET publication_allowed=1 WHERE source_id='FR-GOV'")
            r=station_summary(*args);self.assertEqual(r['stations'],2);self.assertEqual(r['mean'],2.5)
        finally:c.close()
