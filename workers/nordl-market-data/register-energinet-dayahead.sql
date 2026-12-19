-- CE14: register Energinet (Energi Data Service, CC BY 4.0) and the DK1/DK2 day-ahead daily-mean series.
-- Energinet is already a source of the Energy site (energinet-v1.json); this adds it to the Market Data Engine.
-- Apply only with the owner's OK:
--   wrangler d1 execute nordl-market-data --remote --file workers/nordl-market-data/register-energinet-dayahead.sql
INSERT OR IGNORE INTO market_sources(source_id,name,website,license_url,license_status,collection_allowed,retention_allowed,publication_allowed,enabled)
VALUES('energinet','Energinet (Energi Data Service)','https://www.energidataservice.dk/','https://www.energidataservice.dk/Conditions_for_use_of_Danish_public_sector_data-License_for_use_of_data_in_ED.pdf','CC-BY-4.0',1,1,1,1);
INSERT OR IGNORE INTO market_series(series_id,source_id,name,category,unit,currency,frequency,observation_type,source_url,enabled)
VALUES('POWER-DA-DK1','energinet','DK1 day-ahead price, daily mean','power','EUR/MWh','EUR','daily','day_ahead_daily_mean',
 'https://www.energidataservice.dk/tso-electricity/DayAheadPrices',1);
INSERT OR IGNORE INTO market_series(series_id,source_id,name,category,unit,currency,frequency,observation_type,source_url,enabled)
VALUES('POWER-DA-DK2','energinet','DK2 day-ahead price, daily mean','power','EUR/MWh','EUR','daily','day_ahead_daily_mean',
 'https://www.energidataservice.dk/tso-electricity/DayAheadPrices',1);
