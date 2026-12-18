-- Register Statistics Norway's official monthly retail fuel averages.
-- Execute only after the Worker SSB adapter is deployed and validated.
INSERT INTO market_sources
  (source_id,name,website,license_url,license_status,
   collection_allowed,retention_allowed,publication_allowed,enabled)
VALUES
  ('ssb','Statistics Norway','https://www.ssb.no/',
   'https://www.ssb.no/en/diverse/lisens','CC-BY-4.0',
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

INSERT INTO market_series
  (series_id,source_id,name,category,unit,currency,frequency,
   observation_type,source_url,enabled)
VALUES
  ('SSB-FUEL-PETROL95','ssb','Norway retail price: unleaded petrol 95',
   'fuel-retail','NOK/litre','NOK','monthly','retail_price',
   'https://www.ssb.no/en/statbank/table/09654',1),
  ('SSB-FUEL-DIESEL','ssb','Norway retail price: diesel',
   'fuel-retail','NOK/litre','NOK','monthly','retail_price',
   'https://www.ssb.no/en/statbank/table/09654',1)
ON CONFLICT(series_id) DO UPDATE SET
  source_id=excluded.source_id,
  name=excluded.name,
  category=excluded.category,
  unit=excluded.unit,
  currency=excluded.currency,
  frequency=excluded.frequency,
  observation_type=excluded.observation_type,
  source_url=excluded.source_url,
  enabled=1;
