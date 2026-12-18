-- Validated locally on the French daily archive; D1 cost/performance pending.
CREATE INDEX IF NOT EXISTS intl_fuel_recent_cover ON intl_fuel_observations(source_id,reported_at,fuel,price_microunits);
