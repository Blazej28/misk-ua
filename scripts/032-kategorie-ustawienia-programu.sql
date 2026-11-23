-- 032: kategorie kosztów jako ustawienie programu firmy
-- 1) Archiwizacja kategorii: kategoria przypisana do faktur nie jest kasowana, tylko chowana z list wyboru.
-- 2) Kategorie firmy FACHOWCY (branża budowlana), dopisane po istniejących. Nie dubluje nazw.
-- Można uruchomić wielokrotnie. Wycofanie: 032-kategorie-ustawienia-programu-ROLLBACK.sql

ALTER TABLE public.invoice_categories
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

INSERT INTO public.invoice_categories (company_id, name, color, sort_order)
SELECT c.id, d.name, d.color, d.sort_order
FROM public.companies c
CROSS JOIN (VALUES
  ('BHP', 'red', 100),
  ('Usługi prawne', 'green', 110),
  ('Balkony/tarasy', 'teal', 120),
  ('Poprawki', 'amber', 130),
  ('Wykończenie mieszkań', 'blue', 140),
  ('Wykończenie przemysłowe', 'violet', 150),
  ('Płytki', 'orange', 160),
  ('RBH', 'slate', 170),
  ('Ścianki/GK', 'cyan', 180),
  ('Serwis aut', 'pink', 190),
  ('Sprzątanie', 'red', 200),
  ('Szpachlowanie', 'green', 210),
  ('Woda', 'teal', 220),
  ('Firmowe', 'amber', 230),
  ('Hydroizolacja balkony', 'blue', 240),
  ('Naprawa narzędzi', 'violet', 250),
  ('Orth', 'orange', 260),
  ('Malowanie', 'slate', 270),
  ('Sufity modułowe', 'cyan', 280),
  ('Badania medyczne', 'pink', 290),
  ('Auta', 'red', 300),
  ('Przetargi', 'green', 310),
  ('Wszystkie zakresy', 'teal', 320),
  ('Obsługa budowy', 'amber', 330),
  ('Termoizolacja - wełny', 'blue', 340),
  ('Demontaż', 'violet', 350)
) AS d(name, color, sort_order)
WHERE c.id = 'company-1780865862829-lmpe3yveb'
  AND NOT EXISTS (
    SELECT 1 FROM public.invoice_categories x
    WHERE x.company_id = c.id AND lower(btrim(x.name)) = lower(btrim(d.name))
  )
ON CONFLICT DO NOTHING;

-- Lista założona: domyślne kategorie nie zostaną już dołożone przy pierwszym wczytaniu
UPDATE public.companies SET invoice_categories_seeded = true WHERE id = 'company-1780865862829-lmpe3yveb';
