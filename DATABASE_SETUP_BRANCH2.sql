-- ═══════════════════════════════════════════════════════════════════════════════
-- AromaHut Purchase Tracker — BRANCH 2 (Chittoor) — Clean Database Setup
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- Creates a 100% FRESH database schema for Branch 2 (Chittoor):
--   ✓ All tables with the latest columns (all migrations consolidated)
--   ✓ RLS policies (authenticated CRUD + read-only anon public invoice lookup)
--   ✓ Admin edit passcode RPC (verify_admin_passcode)
--   ✓ Realtime publication subscriptions
--   ✓ Storage bucket ("invoices") + policies for PNG/PDF invoice uploads
--   ✗ ZERO customers, ZERO purchases, ZERO products, ZERO categories (clean start)
--
-- Run this ONCE in: New Supabase Project > SQL Editor > New query
-- ═══════════════════════════════════════════════════════════════════════════════


-- ─────────────────────────────────────────────────────────────────────────────
-- 0. EXTENSIONS
-- ─────────────────────────────────────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;


-- ─────────────────────────────────────────────────────────────────────────────
-- 1. MASTER TABLES (Empty — add your Chittoor catalog via Products & Categories)
-- ─────────────────────────────────────────────────────────────────────────────

-- ─── CATEGORIES TABLE ───
CREATE TABLE IF NOT EXISTS categories (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  category_name TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- ─── PRODUCTS TABLE ───
CREATE TABLE IF NOT EXISTS products (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  product_name TEXT NOT NULL,
  category TEXT,
  selling_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_products_name ON products(product_name);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);

-- ─── PRODUCT VARIANTS TABLE ───
CREATE TABLE IF NOT EXISTS product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  ml TEXT NOT NULL,
  variant_name TEXT,
  selling_price NUMERIC(10,2) NOT NULL CHECK (selling_price > 0),
  sku TEXT,
  barcode TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (product_id, ml)
);

CREATE INDEX IF NOT EXISTS idx_variants_product_id ON product_variants(product_id);


-- ─────────────────────────────────────────────────────────────────────────────
-- 2. TRANSACTIONAL TABLES (Empty — fresh start for Chittoor Branch)
-- ─────────────────────────────────────────────────────────────────────────────

-- ─── CUSTOMERS TABLE ───
CREATE TABLE IF NOT EXISTS customers (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  customer_name TEXT NOT NULL,
  phone_number TEXT NOT NULL UNIQUE,
  email TEXT,
  address TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone_number);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(customer_name);

-- ─── PURCHASES TABLE ───
CREATE TABLE IF NOT EXISTS purchases (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  customer_id UUID REFERENCES customers(id) ON DELETE CASCADE,
  billing_mode TEXT DEFAULT 'customer' CHECK (billing_mode IN ('customer', 'quick')),
  purchase_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  total_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  overall_discount NUMERIC DEFAULT 0,
  payment_method TEXT,
  upi_account VARCHAR(10) DEFAULT NULL,
  notes TEXT,
  invoice_number TEXT NOT NULL UNIQUE,
  invoice_pdf_url TEXT,
  invoice_image_url TEXT,
  printed_count INT DEFAULT 0,
  last_printed_at TIMESTAMPTZ,
  whatsapp_sent INT DEFAULT 0,
  whatsapp_sent_at TIMESTAMPTZ,
  is_edited BOOLEAN DEFAULT false,
  edited_at TIMESTAMPTZ,
  edited_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  CONSTRAINT purchases_upi_account_check CHECK (upi_account IN ('upi_1', 'upi_2', 'upi_3') OR upi_account IS NULL)
);

CREATE INDEX IF NOT EXISTS idx_purchases_customer ON purchases(customer_id);
CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(purchase_date DESC);
CREATE INDEX IF NOT EXISTS idx_purchases_billing_mode ON purchases(billing_mode, purchase_date DESC);
CREATE INDEX IF NOT EXISTS idx_purchases_invoice ON purchases(invoice_number);

-- ─── PURCHASE ITEMS TABLE ───
CREATE TABLE IF NOT EXISTS purchase_items (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  variant_id UUID REFERENCES product_variants(id) ON DELETE SET NULL,
  variant_label TEXT,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  discount NUMERIC(10,2) NOT NULL DEFAULT 0,
  total NUMERIC(10,2) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_product ON purchase_items(product_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_variant_id ON purchase_items(variant_id);

-- ─── PURCHASE PAYMENTS TABLE (mixed payment support) ───
CREATE TABLE IF NOT EXISTS purchase_payments (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  payment_method TEXT NOT NULL,
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_purchase_payments_purchase_id ON purchase_payments(purchase_id);

-- ─── RECEIPT LOGS TABLE ───
CREATE TABLE IF NOT EXISTS receipt_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('print', 'whatsapp', 'pdf')),
  performed_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  performed_by UUID REFERENCES auth.users(id),
  customer_name TEXT
);

CREATE INDEX IF NOT EXISTS idx_receipt_logs_purchase ON receipt_logs(purchase_id);

-- ─── PURCHASE EDIT LOGS TABLE ───
CREATE TABLE IF NOT EXISTS purchase_edit_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  edited_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  edited_by TEXT NOT NULL DEFAULT 'admin',
  changes_summary TEXT
);

CREATE INDEX IF NOT EXISTS idx_edit_logs_purchase ON purchase_edit_logs(purchase_id);

-- ─── SETTINGS TABLE (admin passcode) ───
CREATE TABLE IF NOT EXISTS settings (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  setting_key TEXT UNIQUE NOT NULL,
  setting_value TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now()
);


-- ─────────────────────────────────────────────────────────────────────────────
-- 3. ROW LEVEL SECURITY (RLS)
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipt_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_edit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_variants ENABLE ROW LEVEL SECURITY;

-- ─── Customers (strictly authenticated — public invoice QR uses get_public_invoice RPC) ───
DROP POLICY IF EXISTS "Authenticated users can view customers" ON customers;
DROP POLICY IF EXISTS "Authenticated users can insert customers" ON customers;
DROP POLICY IF EXISTS "Authenticated users can update customers" ON customers;
DROP POLICY IF EXISTS "Authenticated users can delete customers" ON customers;
DROP POLICY IF EXISTS "Public can view customers" ON customers;
CREATE POLICY "Authenticated users can view customers" ON customers FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert customers" ON customers FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update customers" ON customers FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can delete customers" ON customers FOR DELETE TO authenticated USING (true);

-- ─── Products ───
DROP POLICY IF EXISTS "Authenticated users can view products" ON products;
DROP POLICY IF EXISTS "Authenticated users can insert products" ON products;
DROP POLICY IF EXISTS "Authenticated users can update products" ON products;
DROP POLICY IF EXISTS "Authenticated users can delete products" ON products;
CREATE POLICY "Authenticated users can view products" ON products FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert products" ON products FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update products" ON products FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can delete products" ON products FOR DELETE TO authenticated USING (true);

-- ─── Categories ───
DROP POLICY IF EXISTS "Authenticated users can view categories" ON categories;
DROP POLICY IF EXISTS "Authenticated users can insert categories" ON categories;
DROP POLICY IF EXISTS "Authenticated users can update categories" ON categories;
DROP POLICY IF EXISTS "Authenticated users can delete categories" ON categories;
CREATE POLICY "Authenticated users can view categories" ON categories FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert categories" ON categories FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update categories" ON categories FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can delete categories" ON categories FOR DELETE TO authenticated USING (true);

-- ─── Purchases ───
DROP POLICY IF EXISTS "Authenticated users can view purchases" ON purchases;
DROP POLICY IF EXISTS "Authenticated users can insert purchases" ON purchases;
DROP POLICY IF EXISTS "Authenticated users can update purchases" ON purchases;
DROP POLICY IF EXISTS "Authenticated users can delete purchases" ON purchases;
DROP POLICY IF EXISTS "Public can view purchases by invoice" ON purchases;
CREATE POLICY "Authenticated users can view purchases" ON purchases FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert purchases" ON purchases FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update purchases" ON purchases FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can delete purchases" ON purchases FOR DELETE TO authenticated USING (true);

-- ─── Purchase Items ───
DROP POLICY IF EXISTS "Authenticated users can view purchase_items" ON purchase_items;
DROP POLICY IF EXISTS "Authenticated users can insert purchase_items" ON purchase_items;
DROP POLICY IF EXISTS "Authenticated users can update purchase_items" ON purchase_items;
DROP POLICY IF EXISTS "Authenticated users can delete purchase_items" ON purchase_items;
DROP POLICY IF EXISTS "Public can view purchase items" ON purchase_items;
CREATE POLICY "Authenticated users can view purchase_items" ON purchase_items FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert purchase_items" ON purchase_items FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update purchase_items" ON purchase_items FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can delete purchase_items" ON purchase_items FOR DELETE TO authenticated USING (true);

-- ─── Purchase Payments ───
DROP POLICY IF EXISTS "Auth users can view purchase_payments" ON purchase_payments;
DROP POLICY IF EXISTS "Auth users can insert purchase_payments" ON purchase_payments;
DROP POLICY IF EXISTS "Auth users can delete purchase_payments" ON purchase_payments;
DROP POLICY IF EXISTS "Public can view purchase_payments" ON purchase_payments;
CREATE POLICY "Auth users can view purchase_payments" ON purchase_payments FOR SELECT TO authenticated USING (true);
CREATE POLICY "Auth users can insert purchase_payments" ON purchase_payments FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Auth users can delete purchase_payments" ON purchase_payments FOR DELETE TO authenticated USING (true);

-- ─── Receipt Logs ───
DROP POLICY IF EXISTS "Authenticated users can view receipt_logs" ON receipt_logs;
DROP POLICY IF EXISTS "Authenticated users can insert receipt_logs" ON receipt_logs;
CREATE POLICY "Authenticated users can view receipt_logs" ON receipt_logs FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert receipt_logs" ON receipt_logs FOR INSERT TO authenticated WITH CHECK (true);

-- ─── Edit Logs (restricted to authenticated users) ───
DROP POLICY IF EXISTS "allow_edit_logs" ON purchase_edit_logs;
CREATE POLICY "allow_edit_logs" ON purchase_edit_logs FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ─── Settings (locked down — only via SECURITY DEFINER functions) ───
DROP POLICY IF EXISTS "deny_settings" ON settings;
CREATE POLICY "deny_settings" ON settings FOR ALL USING (false);

-- ─── Product Variants ───
DROP POLICY IF EXISTS "variants_auth_all" ON product_variants;
CREATE POLICY "variants_auth_all" ON product_variants FOR ALL TO authenticated USING (true) WITH CHECK (true);


-- ─────────────────────────────────────────────────────────────────────────────
-- 4. FUNCTIONS (Admin Passcode Verification & Public Single-Invoice Lookup)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION get_public_invoice(p_invoice_number TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_inv TEXT := TRIM(COALESCE(p_invoice_number, ''));
  v_result JSONB;
BEGIN
  IF LENGTH(v_inv) < 4 OR LENGTH(v_inv) > 64 THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'invoice_number', p.invoice_number,
    'purchase_date', p.purchase_date,
    'total_amount', p.total_amount,
    'overall_discount', COALESCE(p.overall_discount, 0),
    'payment_method', p.payment_method,
    'notes', p.notes,
    'customer_name', COALESCE(c.customer_name, 'Walk-in Customer'),
    'customer_phone', COALESCE(c.phone_number, ''),
    'items', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'product_name', pi.product_name,
          'variant_label', pi.variant_label,
          'quantity', pi.quantity,
          'unit_price', pi.unit_price,
          'discount', COALESCE(pi.discount, 0),
          'total', pi.total
        )
        ORDER BY pi.id ASC
      )
      FROM purchase_items pi
      WHERE pi.purchase_id = p.id
    ), '[]'::jsonb),
    'payment_allocations', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'payment_method', pp.payment_method,
          'amount', pp.amount
        )
        ORDER BY pp.created_at ASC
      )
      FROM purchase_payments pp
      WHERE pp.purchase_id = p.id
    ), '[]'::jsonb)
  )
  INTO v_result
  FROM purchases p
  LEFT JOIN customers c ON c.id = p.customer_id
  WHERE p.invoice_number = v_inv
  LIMIT 1;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION get_public_invoice(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_public_invoice(TEXT) TO anon, authenticated;

CREATE TABLE IF NOT EXISTS admin_auth_attempts (
  user_id UUID PRIMARY KEY,
  failed_count INT NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ
);

ALTER TABLE admin_auth_attempts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_admin_auth_attempts" ON admin_auth_attempts;
CREATE POLICY "deny_admin_auth_attempts" ON admin_auth_attempts FOR ALL USING (false);

CREATE OR REPLACE FUNCTION verify_admin_passcode(input_passcode text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid UUID := auth.uid();
  stored_hash text;
  v_attempt admin_auth_attempts%ROWTYPE;
  v_ok BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF input_passcode IS NULL OR LENGTH(TRIM(input_passcode)) = 0 OR LENGTH(input_passcode) > 64 THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO v_attempt
  FROM admin_auth_attempts
  WHERE user_id = v_uid
  FOR UPDATE;

  IF FOUND AND v_attempt.locked_until IS NOT NULL AND v_attempt.locked_until > now() THEN
    RAISE EXCEPTION 'Too many failed passcode attempts. Please wait 15 minutes and try again.';
  END IF;

  SELECT setting_value INTO stored_hash
  FROM settings WHERE setting_key = 'admin_edit_passcode';
  IF stored_hash IS NULL THEN RETURN FALSE; END IF;

  v_ok := (crypt(input_passcode, stored_hash) = stored_hash);
  IF v_ok THEN
    DELETE FROM admin_auth_attempts WHERE user_id = v_uid;
    RETURN TRUE;
  END IF;

  IF NOT FOUND OR v_attempt.window_started_at < now() - INTERVAL '15 minutes' THEN
    INSERT INTO admin_auth_attempts (user_id, failed_count, window_started_at, locked_until)
    VALUES (v_uid, 1, now(), NULL)
    ON CONFLICT (user_id) DO UPDATE
      SET failed_count = 1, window_started_at = now(), locked_until = NULL;
  ELSE
    INSERT INTO admin_auth_attempts (user_id, failed_count, window_started_at, locked_until)
    VALUES (
      v_uid,
      v_attempt.failed_count + 1,
      v_attempt.window_started_at,
      CASE WHEN v_attempt.failed_count + 1 >= 5 THEN now() + INTERVAL '15 minutes' ELSE NULL END
    )
    ON CONFLICT (user_id) DO UPDATE
      SET failed_count = admin_auth_attempts.failed_count + 1,
          locked_until = CASE
            WHEN admin_auth_attempts.failed_count + 1 >= 5 THEN now() + INTERVAL '15 minutes'
            ELSE NULL
          END;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION verify_admin_passcode(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION verify_admin_passcode(text) FROM anon;
GRANT EXECUTE ON FUNCTION verify_admin_passcode(text) TO authenticated;

CREATE OR REPLACE FUNCTION change_admin_passcode(current_passcode TEXT, new_passcode TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_verified BOOLEAN;
BEGIN
  IF new_passcode IS NULL OR LENGTH(TRIM(new_passcode)) < 6 OR LENGTH(new_passcode) > 64 THEN
    RAISE EXCEPTION 'New passcode must be between 6 and 64 characters.';
  END IF;

  v_verified := verify_admin_passcode(current_passcode);
  IF NOT v_verified THEN RETURN FALSE; END IF;

  INSERT INTO settings (setting_key, setting_value, updated_at)
  VALUES ('admin_edit_passcode', crypt(TRIM(new_passcode), gen_salt('bf', 10)), now())
  ON CONFLICT (setting_key) DO UPDATE
    SET setting_value = crypt(TRIM(new_passcode), gen_salt('bf', 10)), updated_at = now();

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION change_admin_passcode(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION change_admin_passcode(TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION change_admin_passcode(TEXT, TEXT) TO authenticated;

-- Initial admin edit passcode (only inserted if missing — never overwrites customized passcodes)
INSERT INTO settings (setting_key, setting_value)
VALUES ('admin_edit_passcode', crypt('5121', gen_salt('bf', 10)))
ON CONFLICT (setting_key) DO NOTHING;


-- ─────────────────────────────────────────────────────────────────────────────
-- 5. STORAGE BUCKET & POLICIES (for WhatsApp / PDF Invoices)
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('invoices', 'invoices', true, 10485760, ARRAY['image/png', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Authenticated upload invoices" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated update invoices" ON storage.objects;
DROP POLICY IF EXISTS "Public read invoices" ON storage.objects;

CREATE POLICY "Authenticated upload invoices"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'invoices');

CREATE POLICY "Authenticated update invoices"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'invoices') WITH CHECK (bucket_id = 'invoices');

CREATE POLICY "Public read invoices"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'invoices');


-- ─────────────────────────────────────────────────────────────────────────────
-- 6. REALTIME SUBSCRIPTIONS
-- ─────────────────────────────────────────────────────────────────────────────

DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE customers;    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE products;     EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE purchases;    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE purchase_items; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- RECEIPT & INVOICE SETTINGS (dynamic shop profile for receipts & invoices)
-- ============================================================================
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
  ON receipt_settings FOR SELECT TO authenticated, anon USING (true);

DROP POLICY IF EXISTS "Authenticated insert receipt_settings" ON receipt_settings;
CREATE POLICY "Authenticated insert receipt_settings"
  ON receipt_settings FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated update receipt_settings" ON receipt_settings;
CREATE POLICY "Authenticated update receipt_settings"
  ON receipt_settings FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
WHERE id = 'invoices';

DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE receipt_settings; EXCEPTION WHEN duplicate_object THEN NULL; END $$;


-- ═══════════════════════════════════════════════════════════════════════════════
-- ✅ SETUP COMPLETE — 100% FRESH BRANCH 2 (CHITTOOR) DATABASE
-- ═══════════════════════════════════════════════════════════════════════════════
-- All tables and storage bucket are created with ZERO sample/branch-1 data.
-- Add your Chittoor categories & products directly in the app UI after signing in.
-- ═══════════════════════════════════════════════════════════════════════════════
