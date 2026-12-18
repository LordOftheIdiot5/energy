-- Separate national/aggregate price series from station observations.
CREATE TABLE IF NOT EXISTS intl_fuel_benchmarks (
 source_id TEXT NOT NULL REFERENCES intl_fuel_sources(source_id),
 region TEXT NOT NULL, fuel TEXT NOT NULL,
 observed_date TEXT NOT NULL,
 tax_basis TEXT NOT NULL CHECK(tax_basis IN ('inclusive','exclusive')),
 currency TEXT NOT NULL CHECK(length(currency)=3),
 unit TEXT NOT NULL CHECK(unit IN ('litre','tonne')),
 price_microunits INTEGER NOT NULL CHECK(price_microunits>0),
 archive_sha256 TEXT NOT NULL,
 PRIMARY KEY(source_id,region,fuel,observed_date,tax_basis),
 FOREIGN KEY(source_id,archive_sha256) REFERENCES intl_fuel_archives(source_id,sha256)
);
INSERT OR IGNORE INTO intl_fuel_sources(source_id,source_url,license)
VALUES('EU-WOB','https://energy.ec.europa.eu/data-and-analysis/weekly-oil-bulletin_en','European Commission reuse policy (Decision 2011/833/EU): reuse allowed with acknowledgement "Source: European Commission, Weekly Oil Bulletin"; owner confirmed 2026-12-18');
