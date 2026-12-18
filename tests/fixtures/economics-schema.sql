-- Copied from the live nordl-market-data D1 schema (2026-12-19) for the economics route tests.
CREATE TABLE market_sources (     source_id TEXT PRIMARY KEY,     name TEXT NOT NULL,     website TEXT,     license_url TEXT,     license_status TEXT NOT NULL DEFAULT 'pending',     collection_allowed INTEGER DEFAULT 0,     retention_allowed INTEGER DEFAULT 0,     publication_allowed INTEGER DEFAULT 0,     enabled INTEGER DEFAULT 0,     created_at TEXT DEFAULT CURRENT_TIMESTAMP );

CREATE TABLE market_series (     series_id TEXT PRIMARY KEY,     source_id TEXT NOT NULL,     name TEXT NOT NULL,     category TEXT NOT NULL,     unit TEXT NOT NULL,     currency TEXT,     frequency TEXT NOT NULL,     observation_type TEXT NOT NULL,     source_url TEXT,     enabled INTEGER DEFAULT 0,     created_at TEXT DEFAULT CURRENT_TIMESTAMP,     FOREIGN KEY (source_id)         REFERENCES market_sources(source_id) );

CREATE TABLE market_observations (     series_id TEXT NOT NULL,     observation_date TEXT NOT NULL,     value REAL NOT NULL,     retrieved_at TEXT NOT NULL,     revision INTEGER DEFAULT 1,     PRIMARY KEY (series_id, observation_date),     FOREIGN KEY (series_id)         REFERENCES market_series(series_id) );

CREATE TABLE market_datasets (  dataset_id TEXT PRIMARY KEY,  source_id TEXT NOT NULL,  name TEXT NOT NULL,  frequency TEXT NOT NULL,  source_url TEXT NOT NULL,  format TEXT NOT NULL,  enabled INTEGER NOT NULL DEFAULT 0,  FOREIGN KEY(source_id)  REFERENCES market_sources(source_id) );

CREATE TABLE statistical_series (  series_id TEXT PRIMARY KEY,  dataset_id TEXT NOT NULL,  geography TEXT NOT NULL,  frequency TEXT NOT NULL,  unit TEXT NOT NULL,  dimensions_json TEXT NOT NULL,  name TEXT NOT NULL,  created_at TEXT DEFAULT CURRENT_TIMESTAMP,  FOREIGN KEY(dataset_id)  REFERENCES market_datasets(dataset_id) );

CREATE TABLE statistical_observations (  series_id TEXT NOT NULL,  period TEXT NOT NULL,  value REAL NOT NULL,  observation_status TEXT,  retrieved_at TEXT NOT NULL,  revision INTEGER NOT NULL DEFAULT 1,  PRIMARY KEY(series_id,period),  FOREIGN KEY(series_id)  REFERENCES statistical_series(series_id) );

CREATE TABLE commodity_series_permissions (     dataset_id TEXT NOT NULL,     series_key TEXT NOT NULL,     series_name TEXT NOT NULL,     unit TEXT,     original_provider TEXT,     license_url TEXT,     license_status TEXT NOT NULL DEFAULT 'pending',     collection_allowed INTEGER NOT NULL DEFAULT 0,     retention_allowed INTEGER NOT NULL DEFAULT 0,     publication_allowed INTEGER NOT NULL DEFAULT 0,     reviewed_at TEXT,     PRIMARY KEY (dataset_id, series_key),     FOREIGN KEY (dataset_id)         REFERENCES market_datasets(dataset_id) );
