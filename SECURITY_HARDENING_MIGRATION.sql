-- ============================================================================
-- SECURITY HARDENING MIGRATION — Branch 2 (Chittoor)
-- Run this once in Supabase SQL Editor (Project: utpbzfffnqewisiajmqm).
--
-- What this secures:
--   1. Drops broad anonymous SELECT policies on customers, purchases,
--      purchase_items, and purchase_payments (prevents public PII dumping).
--   2. Replaces public invoice lookup with a strict, single-record RPC
--      `get_public_invoice(p_invoice_number TEXT)` for QR code invoice links.
--   3. Adds server-side brute-force rate limiting & authentication checks to
--      `verify_admin_passcode`, and revokes anonymous RPC access.
--   4. Adds `change_admin_passcode` RPC (authenticated, rate-limited, bcrypt bf=10)
--      without altering your currently saved admin passcode.
-- ============================================================================

-- 1. Lock down anonymous table enumeration while preserving QR /invoice/:invoiceNumber
DROP POLICY IF EXISTS "Public can view customers" ON customers;
DROP POLICY IF EXISTS "Public can view purchases by invoice" ON purchases;
DROP POLICY IF EXISTS "Public can view purchase items" ON purchase_items;
DROP POLICY IF EXISTS "Public can view purchase_payments" ON purchase_payments;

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
  -- Enforce basic invoice number format to discourage enumeration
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

-- 2. Private rate-limit ledger for admin passcode verification
CREATE TABLE IF NOT EXISTS admin_auth_attempts (
  user_id UUID PRIMARY KEY,
  failed_count INT NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ
);

ALTER TABLE admin_auth_attempts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "deny_admin_auth_attempts" ON admin_auth_attempts;
CREATE POLICY "deny_admin_auth_attempts" ON admin_auth_attempts FOR ALL USING (false);

-- 3. Require authentication + enforce 5-attempt / 15-min lockout on verify_admin_passcode
CREATE OR REPLACE FUNCTION verify_admin_passcode(input_passcode TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_stored_hash TEXT;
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

  SELECT setting_value INTO v_stored_hash
  FROM settings
  WHERE setting_key = 'admin_edit_passcode';

  IF v_stored_hash IS NULL THEN
    RETURN FALSE;
  END IF;

  v_ok := (crypt(input_passcode, v_stored_hash) = v_stored_hash);

  IF v_ok THEN
    DELETE FROM admin_auth_attempts WHERE user_id = v_uid;
    RETURN TRUE;
  END IF;

  -- Record failed attempt; lock out for 15 minutes after 5 consecutive failures
  IF NOT FOUND OR v_attempt.window_started_at < now() - INTERVAL '15 minutes' THEN
    INSERT INTO admin_auth_attempts (user_id, failed_count, window_started_at, locked_until)
    VALUES (v_uid, 1, now(), NULL)
    ON CONFLICT (user_id) DO UPDATE
      SET failed_count = 1,
          window_started_at = now(),
          locked_until = NULL;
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

REVOKE ALL ON FUNCTION verify_admin_passcode(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION verify_admin_passcode(TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION verify_admin_passcode(TEXT) TO authenticated;

-- 4. Optional RPC to safely change the admin passcode (bcrypt cost 10)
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
  IF NOT v_verified THEN
    RETURN FALSE;
  END IF;

  INSERT INTO settings (setting_key, setting_value, updated_at)
  VALUES ('admin_edit_passcode', crypt(TRIM(new_passcode), gen_salt('bf', 10)), now())
  ON CONFLICT (setting_key) DO UPDATE
    SET setting_value = crypt(TRIM(new_passcode), gen_salt('bf', 10)),
        updated_at = now();

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION change_admin_passcode(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION change_admin_passcode(TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION change_admin_passcode(TEXT, TEXT) TO authenticated;
