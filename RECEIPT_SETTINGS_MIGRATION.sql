-- ============================================================================
-- RECEIPT & INVOICE SETTINGS MIGRATION — Branch 2 (Chittoor)
-- Run this once in your Supabase SQL Editor (Project: utpbzfffnqewisiajmqm).
-- Safe to re-run (idempotent).
-- ============================================================================

-- 1. Dedicated public-safe table for dynamic receipt & invoice shop details
--    (Keeps `settings` locked down because `settings` stores admin_edit_passcode.)
CREATE TABLE IF NOT EXISTS receipt_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  shop_name TEXT NOT NULL DEFAULT 'AromaHut Perfumes',
  logo_url TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  contact_number TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  gst_number TEXT NOT NULL DEFAULT '',
  footer_message TEXT NOT NULL DEFAULT 'Thank You! Visit Again',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE receipt_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read receipt_settings" ON receipt_settings;
CREATE POLICY "Public read receipt_settings"
  ON receipt_settings
  FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "Authenticated insert receipt_settings" ON receipt_settings;
CREATE POLICY "Authenticated insert receipt_settings"
  ON receipt_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated update receipt_settings" ON receipt_settings;
CREATE POLICY "Authenticated update receipt_settings"
  ON receipt_settings
  FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- 2. Allow PNG/JPEG/WEBP company logos in the existing public `invoices` bucket
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
WHERE id = 'invoices';

-- 3. Enable realtime updates on receipt_settings
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE receipt_settings;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
