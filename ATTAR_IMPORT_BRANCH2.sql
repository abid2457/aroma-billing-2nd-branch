-- ============================================================================
-- ATTAR IMPORT — Branch 2 (Chittoor) from Aroma_Other_Category_Import.xlsx
-- 53 unique attars | Category: Attars | Variants: 30 ml (500), 50 ml (800), 100 ml (1500)
-- Single VALUES list, one name per row, duplicate-safe & idempotent.
-- ============================================================================

INSERT INTO categories (category_name)
VALUES ('Attars')
ON CONFLICT (category_name) DO NOTHING;

WITH attar_list(product_name) AS (
  VALUES
    ('ASEEL'),
    ('AMEER AL OUD'),
    ('MUSK'),
    ('SABAYA'),
    ('LOVELY'),
    ('MUSK MELAN'),
    ('EGYPT MUSK'),
    ('OUD MUKALATH'),
    ('WHITE MUSK'),
    ('POISON'),
    ('CHOCO LAVA'),
    ('CARAMEL'),
    ('ROYAL MIRAGE'),
    ('VOW'),
    ('J FIRDOWS'),
    ('BLUE VELVET'),
    ('CHERRY BLOSOM ATTAR'),
    ('AQ SHANAYA'),
    ('CHOCO MUSK'),
    ('LAVENDER'),
    ('JASMIN'),
    ('ROSE'),
    ('COFFE'),
    ('ZAM ZAM'),
    ('DOVE'),
    ('AMBARI'),
    ('KASTURI MIX'),
    ('FIRST RAIN'),
    ('BISCUIT'),
    ('MYSORE SANDAL'),
    ('MARJ'),
    ('CHIFFU'),
    ('MADEENA OUD'),
    ('PURPLE MUSK'),
    ('MILLION DOLLAR'),
    ('ARABIAN OUD'),
    ('AMBER OUD'),
    ('SANDAL'),
    ('BIN SHEIK'),
    ('SHAHI OUD'),
    ('MUSK RIJALI'),
    ('Marakuja'),
    ('MUSK KHALEEJ'),
    ('WHITE OUD'),
    ('KUWITY'),
    ('MAJMUA'),
    ('BRUTE'),
    ('jawwadhu'),
    ('CHELSA'),
    ('kunafa'),
    ('LYCHEE'),
    ('ORANGE'),
    ('MIXED FRUIT')
),
inserted AS (
  INSERT INTO products (product_name, category, selling_price, description)
  SELECT l.product_name, 'Attars', 500.00, NULL
  FROM attar_list l
  WHERE NOT EXISTS (
    SELECT 1 FROM products p
    WHERE LOWER(TRIM(COALESCE(p.category, ''))) = 'attars'
      AND LOWER(TRIM(REGEXP_REPLACE(p.product_name, '\s+', ' ', 'g'))) = LOWER(TRIM(l.product_name))
  )
  RETURNING id
),
target_products AS (
  SELECT id FROM inserted
  UNION
  SELECT p.id
  FROM products p
  JOIN attar_list l
    ON LOWER(TRIM(COALESCE(p.category, ''))) = 'attars'
   AND LOWER(TRIM(REGEXP_REPLACE(p.product_name, '\s+', ' ', 'g'))) = LOWER(TRIM(l.product_name))
)
INSERT INTO product_variants (product_id, ml, selling_price, is_active)
SELECT tp.id, s.ml, s.selling_price, TRUE
FROM target_products tp
CROSS JOIN (VALUES
  ('30 ml', 500.00),
  ('50 ml', 800.00),
  ('100 ml', 1500.00)
) AS s(ml, selling_price)
WHERE NOT EXISTS (
  SELECT 1 FROM product_variants pv
  WHERE pv.product_id = tp.id
    AND LOWER(REPLACE(TRIM(pv.ml), ' ', '')) = LOWER(REPLACE(TRIM(s.ml), ' ', ''))
)
ON CONFLICT (product_id, ml) DO NOTHING;
