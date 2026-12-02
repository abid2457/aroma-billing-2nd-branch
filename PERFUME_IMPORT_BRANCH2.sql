-- ============================================================================
-- PERFUME IMPORT — Branch 2 (Chittoor) from Aroma_Perfume_Import.xlsx
-- 83 unique perfumes | Category: PERFUMES | Variants: 30 ml (600), 50 ml (900), 100 ml (1700)
-- Single VALUES list, duplicate-safe & idempotent (inserts missing & updates existing prices).
-- ============================================================================

INSERT INTO categories (category_name)
VALUES ('PERFUMES')
ON CONFLICT (category_name) DO NOTHING;

WITH perfume_list(product_name) AS (
  VALUES
    ('1 Million Paco Rabanne'),
    ('Acqua di Gio Giorgio Armani'),
    ('Creed Aventus'),
    ('Bleu de Chanel'),
    ('Good Girl Carolina Herrera'),
    ('CK Calvin Klein'),
    ('Cool Water Davidoff'),
    ('David Beckham Homme'),
    ('Dunhill Icon'),
    ('Elysium Roja'),
    ('Stronger With You'),
    ('Eros Versace'),
    ('Hugo Boss'),
    ('Hawas for Him'),
    ('Jaguar Classic Black'),
    ('Legend Mont Blanc'),
    ('Ombre Leather Tom Ford'),
    ('Polo Deep Blue'),
    ('Sauvage Dior'),
    ('Terre d''Hermes'),
    ('Tuscan Leather Tom Ford'),
    ('Ultra Male Jean Paul'),
    ('Wanted by Night Azzaro'),
    ('B O P YSL'),
    ('Blue Lady Rasasi'),
    ('Burberry Her'),
    ('Chanel Chance'),
    ('Chanel No 5'),
    ('Coco Mademoiselle Chanel'),
    ('Goddess Burberry'),
    ('Gucci Flora'),
    ('Gucci Rush'),
    ('La Nuit Tresor'),
    ('Yellow Diamond Versace'),
    ('Bright Crystal Versace'),
    ('Baccarat Rouge 540'),
    ('Badee Al Oud Lattafa'),
    ('Fucking Fabulous'),
    ('Imperial Valley Gissah'),
    ('Oud Wood Tom Ford'),
    ('Black Orchid Tom Ford'),
    ('Luna Rossa Ocean Prada'),
    ('Khamrah Lattafa'),
    ('Eternity for Men CK'),
    ('London for Men Burberry'),
    ('Oud Bouquet Lancome'),
    ('Tobacco Vanille Tom Ford'),
    ('Mizyaan Ajmal'),
    ('Coffee & Whiskey'),
    ('Exotic Boadicea'),
    ('Ombre Nomade'),
    ('Emblem Montblanc'),
    ('Charlie Revlon'),
    ('Pink Chiffon'),
    ('Lamsat Harir'),
    ('Burberry Her Elixir'),
    ('Taj Sunset Escada'),
    ('Jordan Power'),
    ('Vanilla The Body Shop'),
    ('Imagination'),
    ('Pacific Chill'),
    ('English Lavender Yardley'),
    ('Pasha Cartier'),
    ('9 PM Afnan'),
    ('Invictus Aqua'),
    ('Y YSL'),
    ('Hawas Ice'),
    ('Miss Dior'),
    ('Khamrah Qahwa'),
    ('Oriana Parfums de Marly'),
    ('CR 7'),
    ('The Most Wanted Azzaro'),
    ('Hawas Fire'),
    ('Vampire Blood'),
    ('Althair de Marly'),
    ('Cool Water Women'),
    ('9 PM Night Out Afnan'),
    ('Flora Gorgeous Magnolia'),
    ('Sauvage Elixir'),
    ('L''Eau d''Issey Issey Miyake'),
    ('Still Jennifer'),
    ('Balmani Paris'),
    ('Marj')
),
pricing(ml, selling_price) AS (
  VALUES
    ('30 ml', 600.00),
    ('50 ml', 900.00),
    ('100 ml', 1700.00)
),
inserted AS (
  INSERT INTO products (product_name, category, selling_price, description)
  SELECT l.product_name, 'PERFUMES', 600.00, NULL
  FROM perfume_list l
  WHERE NOT EXISTS (
    SELECT 1 FROM products p
    WHERE LOWER(TRIM(COALESCE(p.category, ''))) = 'perfumes'
      AND LOWER(TRIM(REGEXP_REPLACE(p.product_name, '\s+', ' ', 'g'))) = LOWER(TRIM(l.product_name))
  )
  RETURNING id
),
updated_products AS (
  UPDATE products p
  SET selling_price = 600.00
  FROM perfume_list l
  WHERE LOWER(TRIM(COALESCE(p.category, ''))) = 'perfumes'
    AND LOWER(TRIM(REGEXP_REPLACE(p.product_name, '\s+', ' ', 'g'))) = LOWER(TRIM(l.product_name))
    AND p.selling_price IS DISTINCT FROM 600.00
  RETURNING p.id
),
target_products AS (
  SELECT id FROM inserted
  UNION
  SELECT p.id
  FROM products p
  JOIN perfume_list l
    ON LOWER(TRIM(COALESCE(p.category, ''))) = 'perfumes'
   AND LOWER(TRIM(REGEXP_REPLACE(p.product_name, '\s+', ' ', 'g'))) = LOWER(TRIM(l.product_name))
),
updated_variants AS (
  UPDATE product_variants pv
  SET selling_price = pr.selling_price,
      updated_at = now()
  FROM target_products tp
  JOIN pricing pr ON TRUE
  WHERE pv.product_id = tp.id
    AND LOWER(REPLACE(TRIM(pv.ml), ' ', '')) = LOWER(REPLACE(TRIM(pr.ml), ' ', ''))
    AND pv.selling_price IS DISTINCT FROM pr.selling_price
  RETURNING pv.id
)
INSERT INTO product_variants (product_id, ml, selling_price, is_active)
SELECT tp.id, pr.ml, pr.selling_price, TRUE
FROM target_products tp
CROSS JOIN pricing pr
WHERE NOT EXISTS (
  SELECT 1 FROM product_variants pv
  WHERE pv.product_id = tp.id
    AND LOWER(REPLACE(TRIM(pv.ml), ' ', '')) = LOWER(REPLACE(TRIM(pr.ml), ' ', ''))
)
ON CONFLICT (product_id, ml) DO NOTHING;
