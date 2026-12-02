-- ============================================================================
-- PERFUME IMPORT — Branch 2 (Chittoor) from Aroma_Perfume_Import.xlsx
-- Total unique perfumes: 83 | Category: PERFUMES | Variants: 30 ml, 50 ml, 100 ml
-- Pricing structure: 30 ml = 500.00, 50 ml = 800.00, 100 ml = 1500.00
-- Safe & idempotent: skips duplicate product names and existing variant sizes.
-- ============================================================================

INSERT INTO categories (category_name)
VALUES ('PERFUMES')
ON CONFLICT (category_name) DO NOTHING;

-- 1. Insert unique perfume products (skipping any case/whitespace-insensitive match)
INSERT INTO products (product_name, category, selling_price, description)
SELECT v.product_name, 'PERFUMES', 500.00, NULL
FROM (VALUES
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
) AS v(product_name)
WHERE NOT EXISTS (
  SELECT 1 FROM products p
  WHERE LOWER(TRIM(REGEXP_REPLACE(p.product_name, '\s+', ' ', 'g'))) = LOWER(TRIM(v.product_name))
);

-- 2. Insert 30 ml (500), 50 ml (800), and 100 ml (1500) variants for each imported perfume
INSERT INTO product_variants (product_id, ml, selling_price, is_active)
SELECT p.id, s.ml, s.selling_price, TRUE
FROM (VALUES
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
) AS target(product_name)
JOIN LATERAL (
  SELECT id FROM products p
  WHERE LOWER(TRIM(REGEXP_REPLACE(p.product_name, '\s+', ' ', 'g'))) = LOWER(TRIM(target.product_name))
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
    AND LOWER(TRIM(pv.ml)) = LOWER(TRIM(s.ml))
)
ON CONFLICT (product_id, ml) DO NOTHING;
