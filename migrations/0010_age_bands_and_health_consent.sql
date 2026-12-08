-- Vossan AI — Neutral Age-Band Architecture, Consumer Health Data Sync Consent & Leaderboard Privacy
-- Migration: 0010_age_bands_and_health_consent.sql
-- Verified base table: `users` (primary key `user_id`) from 0001_premium_initial_schema.sql.

ALTER TABLE users ADD COLUMN age_band TEXT CHECK (age_band IN ('13_15', '16_17', '18_plus'));
ALTER TABLE users ADD COLUMN turns_18_month TEXT;
ALTER TABLE users ADD COLUMN health_data_sync_consented_at_ms INTEGER;
ALTER TABLE users ADD COLUMN leaderboard_opted_in INTEGER NOT NULL DEFAULT 0;
