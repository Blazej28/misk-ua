-- 121: Moduł „Kasa fiskalna” włączany na życzenie (Ustawienia faktur → Kasa fiskalna / Ustawienia programu → Moduły).
--   Karta „Sprzedaż z kasy fiskalnej” w Fakturach sprzedaży pokazuje się tylko w firmach z włączonym modułem.
--   Nowe firmy: moduł wyłączony (domyślna wartość companies.disabled_modules).
--   Istniejące firmy: wyłączony, chyba że mają już raporty z kasy albo to DOPIESZCZANIE WNĘTRZ (potrzebuje raportów).
--   Uprawnienie „Kasjer” (cash_reports) jest w company_users.permissions (text[]), nie wymaga zmian w bazie.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 121-kasa-fiskalna-ROLLBACK.sql
ALTER TABLE public.companies ALTER COLUMN disabled_modules SET DEFAULT '{site_workers,cash_register}'::text[];

UPDATE public.companies c
SET disabled_modules = array_append(coalesce(c.disabled_modules, '{}'), 'cash_register')
WHERE NOT ('cash_register' = ANY (coalesce(c.disabled_modules, '{}')))
  AND NOT EXISTS (SELECT 1 FROM public.cash_register_reports r WHERE r.company_id = c.id)
  AND c.name NOT ILIKE 'DOPIESZCZANIE WNĘTRZ%';
