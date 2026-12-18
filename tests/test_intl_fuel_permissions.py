import sqlite3,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from intl_fuel_permissions import require_permission,require_ingestion
class PermissionTests(unittest.TestCase):
    def setUp(self):
        self.c=sqlite3.connect(':memory:')
        self.c.executescript((ROOT/'workers/nordl-market-data/fuel-international-pilot.sql').read_text())
    def tearDown(self):self.c.close()
    def test_default_denial(self):
        for op in ('collect','retain','publish'):
            with self.assertRaises(PermissionError):require_permission(self.c,'FR-GOV',op)
    def test_unknown_source(self):
        with self.assertRaises(PermissionError):require_ingestion(self.c,'UNKNOWN')
    def test_independent_permissions(self):
        self.c.execute("UPDATE intl_fuel_sources SET collection_allowed=1 WHERE source_id='FR-GOV'")
        with self.assertRaises(PermissionError):require_ingestion(self.c,'FR-GOV')
        self.c.execute("UPDATE intl_fuel_sources SET retention_allowed=1 WHERE source_id='FR-GOV'")
        require_ingestion(self.c,'FR-GOV')
        with self.assertRaises(PermissionError):require_permission(self.c,'FR-GOV','publish')
    def test_unknown_operation(self):
        with self.assertRaises(ValueError):require_permission(self.c,'FR-GOV','delete')
