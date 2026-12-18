import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "workers" / "nordl-market-data" / "register-drivstoffpriser.sql"

class DrivstoffpriserSchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("""
            CREATE TABLE market_sources (
                source_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                website TEXT,
                license_url TEXT,
                license_status TEXT NOT NULL,
                collection_allowed INTEGER NOT NULL,
                retention_allowed INTEGER NOT NULL,
                publication_allowed INTEGER NOT NULL,
                enabled INTEGER NOT NULL
            )
        """)
        self.db.executescript(MIGRATION.read_text(encoding="utf-8"))

    def tearDown(self):
        self.db.close()

    def test_source_is_registered_with_odbl_permissions(self):
        row = self.db.execute(
            "SELECT license_status,collection_allowed,retention_allowed,publication_allowed,enabled "
            "FROM market_sources WHERE source_id='drivstoffpriser'"
        ).fetchone()
        self.assertEqual(row, ("ODbL-1.0-share-alike", 1, 1, 1, 1))

    def test_station_and_price_tables_enforce_identity_and_ranges(self):
        self.db.execute(
            "INSERT INTO fuel_stations VALUES(?,?,?,?,?,?,?,?,?,?)",
            ("s1","Station","Brand","Road","Oslo",59.9,10.7,"drivstoffpriser","2026-12-18T10:00:00Z","2026-12-18T10:00:00Z")
        )
        self.db.execute(
            "INSERT INTO fuel_station_prices VALUES(?,?,?,?,?,?,?,?)",
            ("s1","petrol95",19.99,"2026-12-18T10:00:00Z",2,"drivstoffpriser","a"*64,"2026-12-18T10:01:00Z")
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO fuel_station_prices VALUES(?,?,?,?,?,?,?,?)",
                ("s1","jetfuel",19.99,"2026-12-18T10:00:00Z",2,"drivstoffpriser","b"*64,"2026-12-18T10:01:00Z")
            )
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(
                "INSERT INTO fuel_station_prices VALUES(?,?,?,?,?,?,?,?)",
                ("s1","diesel",99.0,"2026-12-18T10:00:00Z",2,"drivstoffpriser","c"*64,"2026-12-18T10:01:00Z")
            )

    def test_history_retains_multiple_price_observations(self):
        self.db.execute(
            "INSERT INTO fuel_stations VALUES(?,?,?,?,?,?,?,?,?,?)",
            ("s1","Station","Brand","Road","Oslo",59.9,10.7,"drivstoffpriser","2026-12-18T10:00:00Z","2026-12-18T10:00:00Z")
        )
        for day, price, digest in [
            ("2026-12-17T10:00:00Z", 19.5, "d"*64),
            ("2026-12-18T10:00:00Z", 19.9, "e"*64),
        ]:
            self.db.execute(
                "INSERT INTO fuel_station_price_history VALUES(?,?,?,?,?,?,?,?)",
                ("s1","petrol95",price,day,3,"drivstoffpriser",digest,"2026-12-18T10:01:00Z")
            )
        count = self.db.execute(
            "SELECT COUNT(*) FROM fuel_station_price_history WHERE station_id='s1' AND fuel_type='petrol95'"
        ).fetchone()[0]
        self.assertEqual(count, 2)

if __name__ == "__main__":
    unittest.main()
