-- CE19: register the Energinet capture-price series (Energi Data Service, CC BY 4.0): the day-ahead price weighted
-- by settled hourly wind or solar production per Danish delivery day. Source 'energinet' is already registered (CE14).
-- Apply only with the owner's OK, before the first push that carries production:
--   wrangler d1 execute nordl-market-data --remote --file workers/nordl-market-data/register-energinet-capture.sql
INSERT OR IGNORE INTO market_series(series_id,source_id,name,category,unit,currency,frequency,observation_type,source_url,enabled)
VALUES('POWER-CAPTURE-WIND-DK1','energinet','DK1 wind capture price, daily generation-weighted day-ahead','power','EUR/MWh','EUR','daily','capture_price_daily',
 'https://www.energidataservice.dk/tso-electricity/ProductionConsumptionSettlement',1);
INSERT OR IGNORE INTO market_series(series_id,source_id,name,category,unit,currency,frequency,observation_type,source_url,enabled)
VALUES('POWER-CAPTURE-WIND-DK2','energinet','DK2 wind capture price, daily generation-weighted day-ahead','power','EUR/MWh','EUR','daily','capture_price_daily',
 'https://www.energidataservice.dk/tso-electricity/ProductionConsumptionSettlement',1);
INSERT OR IGNORE INTO market_series(series_id,source_id,name,category,unit,currency,frequency,observation_type,source_url,enabled)
VALUES('POWER-CAPTURE-SOLAR-DK1','energinet','DK1 solar capture price, daily generation-weighted day-ahead','power','EUR/MWh','EUR','daily','capture_price_daily',
 'https://www.energidataservice.dk/tso-electricity/ProductionConsumptionSettlement',1);
INSERT OR IGNORE INTO market_series(series_id,source_id,name,category,unit,currency,frequency,observation_type,source_url,enabled)
VALUES('POWER-CAPTURE-SOLAR-DK2','energinet','DK2 solar capture price, daily generation-weighted day-ahead','power','EUR/MWh','EUR','daily','capture_price_daily',
 'https://www.energidataservice.dk/tso-electricity/ProductionConsumptionSettlement',1);
