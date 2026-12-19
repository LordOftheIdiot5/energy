-- CE11: register EIA US Gulf Coast kerosene-type jet fuel spot in the existing EIA collector.
-- Same source, licence and page format as FUEL-HEATING-OIL. Apply only with the owner's OK:
--   wrangler d1 execute nordl-market-data --remote --file workers/nordl-market-data/register-eia-jet.sql
INSERT OR IGNORE INTO market_series(series_id,source_id,name,category,unit,currency,frequency,observation_type,source_url,enabled)
VALUES('FUEL-JET-USGC','eia','US Gulf Coast kerosene-type jet fuel','refined','USD/gallon','USD','business_day','spot_price',
 'https://www.eia.gov/dnav/pet/hist/EER_EPJK_PF4_RGC_DPGd.htm',1);
