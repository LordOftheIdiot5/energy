-- Norwegian community station prices from Drivstoffpriser.
-- Source database is ODbL 1.0; any published derivative database must
-- retain attribution and comply with the share-alike requirements.
-- Run only after reviewing this migration and the Worker adapter.
CREATE TABLE IF NOT EXISTS fuel_stations (
  station_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand TEXT,
  address TEXT,
  city TEXT,
  latitude REAL NOT NULL CHECK(latitude BETWEEN -90 AND 90),
  longitude REAL NOT NULL CHECK(longitude BETWEEN -180 AND 180),
  source_id TEXT NOT NULL REFERENCES market_sources(source_id),
  source_updated_at TEXT NOT NULL,
  retrieved_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fuel_stations_city ON fuel_stations(city,name);

CREATE TABLE IF NOT EXISTS fuel_station_prices (
  station_id TEXT NOT NULL REFERENCES fuel_stations(station_id),
  fuel_type TEXT NOT NULL CHECK(fuel_type IN ('petrol95','petrol98','diesel')),
  price_nok_litre REAL NOT NULL CHECK(price_nok_litre BETWEEN 5 AND 50),
  reported_at TEXT NOT NULL,
  report_count INTEGER NOT NULL CHECK(report_count>0),
  source_id TEXT NOT NULL REFERENCES market_sources(source_id),
  source_sha256 TEXT NOT NULL CHECK(length(source_sha256)=64),
  imported_at TEXT NOT NULL,
  PRIMARY KEY(station_id,fuel_type)
);
CREATE INDEX IF NOT EXISTS idx_fuel_station_prices_reported ON fuel_station_prices(reported_at DESC);
CREATE INDEX IF NOT EXISTS idx_fuel_station_prices_type ON fuel_station_prices(fuel_type,reported_at DESC);

CREATE TABLE IF NOT EXISTS fuel_station_price_history (
  station_id TEXT NOT NULL REFERENCES fuel_stations(station_id),
  fuel_type TEXT NOT NULL CHECK(fuel_type IN ('petrol95','petrol98','diesel')),
  price_nok_litre REAL NOT NULL CHECK(price_nok_litre BETWEEN 5 AND 50),
  reported_at TEXT NOT NULL,
  report_count INTEGER NOT NULL CHECK(report_count>0),
  source_id TEXT NOT NULL REFERENCES market_sources(source_id),
  source_sha256 TEXT NOT NULL CHECK(length(source_sha256)=64),
  imported_at TEXT NOT NULL,
  PRIMARY KEY(station_id,fuel_type,reported_at,source_sha256)
);
CREATE INDEX IF NOT EXISTS idx_fuel_station_history_station ON fuel_station_price_history(station_id,fuel_type,reported_at DESC);

CREATE TABLE IF NOT EXISTS fuel_station_import_runs (
  run_id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES market_sources(source_id),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  status TEXT NOT NULL,
  stations_exported_at TEXT,
  prices_exported_at TEXT,
  stations_sha256 TEXT CHECK(stations_sha256 IS NULL OR length(stations_sha256)=64),
  prices_sha256 TEXT CHECK(prices_sha256 IS NULL OR length(prices_sha256)=64),
  station_count INTEGER NOT NULL DEFAULT 0,
  price_count INTEGER NOT NULL DEFAULT 0,
  stale_price_count INTEGER NOT NULL DEFAULT 0,
  stations_written INTEGER NOT NULL DEFAULT 0,
  prices_written INTEGER NOT NULL DEFAULT 0,
  license TEXT NOT NULL,
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_fuel_station_import_runs_started ON fuel_station_import_runs(started_at DESC);

INSERT INTO market_sources
  (source_id,name,website,license_url,license_status,
   collection_allowed,retention_allowed,publication_allowed,enabled)
VALUES
  ('drivstoffpriser','Drivstoffpriser community export',
   'https://drivstoffpriser.github.io/Drivstoffpriser-App/data/',
   'https://opendatacommons.org/licenses/odbl/1-0/',
   'ODbL-1.0-share-alike',
   1,1,1,1)
ON CONFLICT(source_id) DO UPDATE SET
  name=excluded.name,
  website=excluded.website,
  license_url=excluded.license_url,
  license_status=excluded.license_status,
  collection_allowed=1,
  retention_allowed=1,
  publication_allowed=1,
  enabled=1;
