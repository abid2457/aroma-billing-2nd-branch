-- ============================================================================
-- ATTAR / OTHER CATEGORY IMPORT — Branch 2 (Chittoor)
-- Source: Aroma_Other_Category_Import.xlsx (53 unique items)
-- Category: Attars | Variants added: 30 ml (500), 50 ml (800), 100 ml (1500)
-- Duplicate-safe:
--   * Attaches 30/50/100 ml variants to existing Attars (exact or spelling alias)
--   * Inserts missing products (e.g. Marakuja) into Attars with base price 500.00
--   * Checks REPLACE(LOWER(ml), ' ', '') so '30ml' & '30 ml' never duplicate
-- ============================================================================

INSERT INTO categories (category_name)
VALUES ('Attars')
ON CONFLICT (category_name) DO NOTHING;

-- Step 1: Insert only products that do not already exist in `Attars` (exact or alias)
WITH excel_attars(excel_name, alias_name) AS (
  VALUES
    ('Aseel', 'aseel'),
    ('Ameer Al Oud', 'ameer al oud'),
    ('Musk', 'musk'),
    ('Sabaya', 'sabaya'),
    ('Lovely', 'lovely'),
    ('Musk Milan', 'musk melan'),
    ('Egpt Musk', 'egypt musk'),
    ('Oud Mukallath', 'oud mukalath'),
    ('White Musk', 'white musk'),
    ('Poison', 'poison'),
    ('Choco Lava', 'choco lava'),
    ('Caramal', 'caramel'),
    ('Royal Miraje', 'royal mirage'),
    ('Vow', 'vow'),
    ('J Firdows', 'j firdows'),
    ('Blue Velvet', 'blue velvet'),
    ('Cherry Blosom', 'cherry blosom attar'),
    ('Shanaya', 'aq shanaya'),
    ('Choco Musk', 'choco musk'),
    ('Lavender', 'lavender'),
    ('Jasmin', 'jasmin'),
    ('Rose', 'rose'),
    ('Coffee', 'coffe'),
    ('Zam Zam', 'zam zam'),
    ('Dove', 'dove'),
    ('Ambari', 'ambari'),
    ('Kasturi Mix', 'kasturi mix'),
    ('First Rain', 'first rain'),
    ('Biscuit', 'biscuit'),
    ('Mysore Sandal', 'mysore sandal'),
    ('Marj', 'marj'),
    ('Chiffu', 'chiffu'),
    ('Madina Oud', 'madeena oud'),
    ('Purple Musk', 'purple musk'),
    ('Million Dollar', 'million dollar'),
    ('Areabion Oud', 'arabian oud'),
    ('Amber Oud', 'amber oud'),
    ('Sandal', 'sandal'),
    ('Binsheak', 'bin sheik'),
    ('Shai Oud', 'shahi oud'),
    ('Rijali', 'musk rijali'),
    ('Marakuja', 'marakuja'),
    ('Khaleej', 'musk khaleej'),
    ('White Oud', 'white oud'),
    ('Kuwite', 'kuwity'),
    ('Majuma', 'majmua'),
    ('Bruit', 'brute'),
    ('Jawwadu', 'jawwadhu'),
    ('Chelsa', 'chelsa'),
    ('Kunafa', 'kunafa'),
    ('Lychee', 'lychee'),
    ('Ornge', 'orange'),
    ('Mix Fruit', 'mixed fruit')
)
INSERT INTO products (product_name, category, selling_price, description)
SELECT e.excel_name, 'Attars', 500.00, NULL
FROM excel_attars e
WHERE NOT EXISTS (
  SELECT 1 FROM products p
  WHERE LOWER(TRIM(COALESCE(p.category, ''))) = 'attars'
    AND LOWER(TRIM(REGEXP_REPLACE(p.product_name, '\s+', ' ', 'g'))) IN (LOWER(e.excel_name), LOWER(e.alias_name))
);

-- Step 2: Add missing 30 ml (500), 50 ml (800), and 100 ml (1500) variants to all 53 Attars
WITH excel_attars(excel_name, alias_name) AS (
  VALUES
    ('Aseel', 'aseel'),
    ('Ameer Al Oud', 'ameer al oud'),
    ('Musk', 'musk'),
    ('Sabaya', 'sabaya'),
    ('Lovely', 'lovely'),
    ('Musk Milan', 'musk melan'),
    ('Egpt Musk', 'egypt musk'),
    ('Oud Mukallath', 'oud mukalath'),
    ('White Musk', 'white musk'),
    ('Poison', 'poison'),
    ('Choco Lava', 'choco lava'),
    ('Caramal', 'caramel'),
    ('Royal Miraje', 'royal mirage'),
    ('Vow', 'vow'),
    ('J Firdows', 'j firdows'),
    ('Blue Velvet', 'blue velvet'),
    ('Cherry Blosom', 'cherry blosom attar'),
    ('Shanaya', 'aq shanaya'),
    ('Choco Musk', 'choco musk'),
    ('Lavender', 'lavender'),
    ('Jasmin', 'jasmin'),
    ('Rose', 'rose'),
    ('Coffee', 'coffe'),
    ('Zam Zam', 'zam zam'),
    ('Dove', 'dove'),
    ('Ambari', 'ambari'),
    ('Kasturi Mix', 'kasturi mix'),
    ('First Rain', 'first rain'),
    ('Biscuit', 'biscuit'),
    ('Mysore Sandal', 'mysore sandal'),
    ('Marj', 'marj'),
    ('Chiffu', 'chiffu'),
    ('Madina Oud', 'madeena oud'),
    ('Purple Musk', 'purple musk'),
    ('Million Dollar', 'million dollar'),
    ('Areabion Oud', 'arabian oud'),
    ('Amber Oud', 'amber oud'),
    ('Sandal', 'sandal'),
    ('Binsheak', 'bin sheik'),
    ('Shai Oud', 'shahi oud'),
    ('Rijali', 'musk rijali'),
    ('Marakuja', 'marakuja'),
    ('Khaleej', 'musk khaleej'),
    ('White Oud', 'white oud'),
    ('Kuwite', 'kuwity'),
    ('Majuma', 'majmua'),
    ('Bruit', 'brute'),
    ('Jawwadu', 'jawwadhu'),
    ('Chelsa', 'chelsa'),
    ('Kunafa', 'kunafa'),
    ('Lychee', 'lychee'),
    ('Ornge', 'orange'),
    ('Mix Fruit', 'mixed fruit')
)
INSERT INTO product_variants (product_id, ml, selling_price, is_active)
SELECT p.id, s.ml, s.selling_price, TRUE
FROM excel_attars e
JOIN LATERAL (
  SELECT id FROM products p
  WHERE LOWER(TRIM(COALESCE(p.category, ''))) = 'attars'
    AND LOWER(TRIM(REGEXP_REPLACE(p.product_name, '\s+', ' ', 'g'))) IN (LOWER(e.excel_name), LOWER(e.alias_name))
  ORDER BY created_at ASC
  LIMIT 1
) p ON TRUE
CROSS JOIN (VALUES
  ('30 ml', 500.00),
  ('50 ml', 800.00),
  ('100 ml', 1500.00)
) AS s(ml, selling_price)
WHERE NOT EXISTS (
  SELECT 1 FROM product_variants pv
  WHERE pv.product_id = p.id
    AND LOWER(REPLACE(TRIM(pv.ml), ' ', '')) = LOWER(REPLACE(TRIM(s.ml), ' ', ''))
)
ON CONFLICT (product_id, ml) DO NOTHING;
