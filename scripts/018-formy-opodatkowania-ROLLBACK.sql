-- Wycofanie 018: przywraca stare wartości tax_form ('vat' | 'ryczalt' | 'kpir') i usuwa nowe kolumny.
-- Uwaga: formy ustawione po migracji (np. CIT, liniowy) zostaną utracone. Ryczałt wraca jako 'ryczalt',
-- ewidencja KPiR jako 'kpir', reszta dostaje wartość sprzed migracji (albo 'vat').
-- Przed wycofaniem bazy wycofaj kod (poprzednie wdrożenie w Vercel).

BEGIN;

ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_tax_form_check;
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_legal_form_check;
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_accounting_records_check;
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_ryczalt_rate_check;

UPDATE public.companies SET tax_form = CASE
    WHEN tax_form = 'ryczalt' THEN 'ryczalt'
    WHEN accounting_records = 'kpir' THEN 'kpir'
    ELSE COALESCE(tax_form_legacy, 'vat') END;

ALTER TABLE public.companies ALTER COLUMN tax_form SET DEFAULT 'vat';

ALTER TABLE public.companies DROP COLUMN IF EXISTS legal_form;
ALTER TABLE public.companies DROP COLUMN IF EXISTS ryczalt_rate;
ALTER TABLE public.companies DROP COLUMN IF EXISTS accounting_records;
ALTER TABLE public.companies DROP COLUMN IF EXISTS tax_form_legacy;

-- Rekordy z nowymi formami w profilu JDG wracają na 'other'.
UPDATE public.accounting_profiles SET taxation_form = 'other'
WHERE taxation_form IN ('skala','liniowy','cit_19','cit_9','estonski_cit');
ALTER TABLE public.accounting_profiles DROP CONSTRAINT IF EXISTS accounting_profiles_taxation_form_check;
ALTER TABLE public.accounting_profiles ADD CONSTRAINT accounting_profiles_taxation_form_check CHECK (
  (taxation_form)::text IN ('ryczalt','kpir','karta_podatkowa','other','not_set'));

COMMIT;
