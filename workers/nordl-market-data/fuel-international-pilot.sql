-- Offline migration candidate; do not apply to production without approval.
CREATE TABLE IF NOT EXISTS intl_fuel_sources (
 source_id TEXT PRIMARY KEY, source_url TEXT NOT NULL, license TEXT NOT NULL,
 collection_allowed INTEGER NOT NULL DEFAULT 0 CHECK(collection_allowed IN (0,1)),
 retention_allowed INTEGER NOT NULL DEFAULT 0 CHECK(retention_allowed IN (0,1)),
 publication_allowed INTEGER NOT NULL DEFAULT 0 CHECK(publication_allowed IN (0,1))
);
CREATE TABLE IF NOT EXISTS intl_fuel_archives (
 source_id TEXT NOT NULL REFERENCES intl_fuel_sources(source_id),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 retrieved_at TEXT NOT NULL, object_key TEXT NOT NULL,
 PRIMARY KEY(source_id,sha256)
);
CREATE TABLE IF NOT EXISTS intl_fuel_stations (
 source_id TEXT NOT NULL REFERENCES intl_fuel_sources(source_id),
 station_id TEXT NOT NULL, country TEXT NOT NULL CHECK(length(country)=2),
 latitude REAL CHECK(latitude BETWEEN -90 AND 90),
 longitude REAL CHECK(longitude BETWEEN -180 AND 180),
 city TEXT, postal_code TEXT, address TEXT,
 PRIMARY KEY(source_id,station_id)
);
CREATE TABLE IF NOT EXISTS intl_fuel_observations (
 source_id TEXT NOT NULL, station_id TEXT NOT NULL, fuel TEXT NOT NULL,
 reported_at TEXT NOT NULL, currency TEXT NOT NULL CHECK(length(currency)=3),
 price_microunits INTEGER NOT NULL CHECK(price_microunits>0),
 archive_sha256 TEXT NOT NULL,
 PRIMARY KEY(source_id,station_id,fuel,reported_at),
 FOREIGN KEY(source_id,station_id) REFERENCES intl_fuel_stations(source_id,station_id),
 FOREIGN KEY(source_id,archive_sha256) REFERENCES intl_fuel_archives(source_id,sha256)
);
CREATE INDEX IF NOT EXISTS intl_fuel_observation_time ON intl_fuel_observations(source_id,fuel,reported_at);
INSERT OR IGNORE INTO intl_fuel_sources(source_id,source_url,license)
VALUES('FR-GOV','https://www.prix-carburants.gouv.fr/rubrique/opendata/','Licence Ouverte / Open Licence');
