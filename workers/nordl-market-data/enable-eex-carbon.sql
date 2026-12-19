-- CE20: switch on the existing EEX carbon review source for the automatic auction push.
-- EEX EU ETS primary-auction results are a free public download; the owner decided on 19 Dec 2026 that all collected
-- data may be used with attribution, and on 19 Dec 2026 that pushed rows passing the strict check are auto-approved.
-- This also opens the existing public read routes /api/v1/carbon/auctions and /api/v1/carbon/revenue (approved rows).
-- Apply only with the owner's OK:
--   wrangler d1 execute nordl-market-data --remote --file workers/nordl-market-data/enable-eex-carbon.sql
UPDATE market_sources
SET license_status='owner-approved-2026-12-19 (EEX public download, attribution)',
    website='https://www.eex.com/en/markets/environmental-markets/eu-ets-auctions',
    collection_allowed=1, retention_allowed=1, publication_allowed=1, enabled=1
WHERE source_id='eex-carbon-review';
