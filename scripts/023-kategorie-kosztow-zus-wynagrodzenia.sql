-- 023: nowe domyślne kategorie kosztów dla firm, które mają już założoną listę kategorii.
-- Firmy bez listy dostaną je przy pierwszym wczytaniu (lib/invoicing/categories.ts).
-- Nie dubluje: pomija nazwy, które firma już ma (unikalny indeks company_id + lower(btrim(name))).
-- Można uruchomić wielokrotnie. Wycofanie: 023-kategorie-kosztow-zus-wynagrodzenia-ROLLBACK.sql

INSERT INTO public.invoice_categories (company_id, name, color, sort_order)
SELECT c.id, d.name, d.color, d.sort_order
FROM public.companies c
CROSS JOIN (VALUES
  ('Użyczenia / pożyczki', 'amber', 71),
  ('Opłaty bankowe', 'cyan', 72),
  ('ZUS', 'red', 73),
  ('PIT-4', 'orange', 74),
  ('Wynagrodzenia', 'violet', 75)
) AS d(name, color, sort_order)
WHERE c.invoice_categories_seeded = true
  AND NOT EXISTS (
    SELECT 1 FROM public.invoice_categories x
    WHERE x.company_id = c.id AND lower(btrim(x.name)) = lower(btrim(d.name))
  )
ON CONFLICT DO NOTHING;
