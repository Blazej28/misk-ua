-- 018: Pełne formy opodatkowania firm (JDG i spółki) w tabeli companies.
--
-- Do tej pory companies.tax_form miało tylko 'vat' | 'ryczalt' | 'kpir' (mieszanka VAT, podatku
-- dochodowego i formy ewidencji). Teraz:
--   legal_form         forma prawna (jdg, spolka_zoo, spolka_jawna, ...)
--   tax_form           forma opodatkowania dochodu (skala, liniowy, ryczalt, karta_podatkowa,
--                      cit_19, cit_9, estonski_cit, not_set)
--   ryczalt_rate       stawka ryczałtu w % (tylko przy tax_form = 'ryczalt')
--   accounting_records forma ewidencji (kpir, ewidencja_przychodow, pelna_ksiegowosc, brak)
--   tax_form_legacy    stara wartość tax_form (do wycofania zmian)
-- VAT zostaje bez zmian w kolumnie vat_payer.
--
-- Mapowanie starych wartości:
--   'vat'     -> tax_form 'not_set' (to była wartość domyślna i nie mówiła nic o podatku dochodowym)
--   'kpir'    -> tax_form 'not_set', accounting_records 'kpir'
--   'ryczalt' -> tax_form 'ryczalt', accounting_records 'ewidencja_przychodow'
-- Forma prawna jest rozpoznawana po nazwie firmy; gdy się nie da, zostaje NULL (do uzupełnienia w formularzu).
--
-- Kolejność: najpierw ten skrypt, potem wdrożenie kodu (skrypt jest zgodny ze starym kodem).
-- Wycofanie: scripts/018-formy-opodatkowania-ROLLBACK.sql

BEGIN;

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS legal_form text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS ryczalt_rate numeric(4,2);
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS accounting_records text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS tax_form_legacy text;

-- Zapamiętaj stare wartości (tylko przy pierwszym uruchomieniu).
UPDATE public.companies SET tax_form_legacy = tax_form WHERE tax_form_legacy IS NULL;

UPDATE public.companies SET
  accounting_records = COALESCE(accounting_records, CASE tax_form
    WHEN 'kpir' THEN 'kpir'
    WHEN 'ryczalt' THEN 'ewidencja_przychodow'
    ELSE NULL END),
  tax_form = CASE tax_form
    WHEN 'ryczalt' THEN 'ryczalt'
    WHEN 'vat' THEN 'not_set'
    WHEN 'kpir' THEN 'not_set'
    ELSE COALESCE(tax_form, 'not_set') END
WHERE tax_form IN ('vat', 'kpir', 'ryczalt') OR tax_form IS NULL;

UPDATE public.companies SET legal_form = CASE
    WHEN name ~* 'sp\.?\s*z\s*o\.?\s*o|spółka z ograniczoną' THEN 'spolka_zoo'
    WHEN name ~* 'prosta spółka akcyjna' THEN 'prosta_spolka_akcyjna'
    WHEN name ~* 'komandytowo-akcyjna|\ms\.?k\.?a\.?$' THEN 'spolka_komandytowo_akcyjna'
    WHEN name ~* 'spółka komandytowa|\msp\.?\s*k\.?$' THEN 'spolka_komandytowa'
    WHEN name ~* 'spółka akcyjna|\ms\.a\.?$' THEN 'spolka_akcyjna'
    WHEN name ~* 'spółka jawna|\msp\.?\s*j\.?$' THEN 'spolka_jawna'
    WHEN name ~* 'spółka partnerska|\msp\.?\s*p\.?$' THEN 'spolka_partnerska'
    WHEN name ~* 'spółka cywilna|\ms\.\s*c\.?$' THEN 'spolka_cywilna'
    ELSE NULL END
WHERE legal_form IS NULL;

-- Spółki kapitałowe i komandytowe prowadzą pełną księgowość.
UPDATE public.companies SET accounting_records = 'pelna_ksiegowosc'
WHERE accounting_records IS NULL
  AND legal_form IN ('spolka_zoo','spolka_akcyjna','prosta_spolka_akcyjna','spolka_komandytowa','spolka_komandytowo_akcyjna');

ALTER TABLE public.companies ALTER COLUMN tax_form SET DEFAULT 'not_set';

ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_legal_form_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_legal_form_check CHECK (legal_form IS NULL OR legal_form IN (
  'jdg','spolka_cywilna','spolka_jawna','spolka_partnerska','spolka_komandytowa',
  'spolka_komandytowo_akcyjna','spolka_zoo','spolka_akcyjna','prosta_spolka_akcyjna','inna'));

-- 'vat' i 'kpir' zostają dozwolone, żeby stara wersja aplikacji działała do czasu wdrożenia nowej.
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_tax_form_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_tax_form_check CHECK (tax_form IS NULL OR tax_form IN (
  'skala','liniowy','ryczalt','karta_podatkowa','cit_19','cit_9','estonski_cit','not_set','vat','kpir'));

ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_accounting_records_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_accounting_records_check CHECK (accounting_records IS NULL OR accounting_records IN (
  'kpir','ewidencja_przychodow','pelna_ksiegowosc','brak'));

ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_ryczalt_rate_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_ryczalt_rate_check CHECK (ryczalt_rate IS NULL OR ryczalt_rate IN (
  2, 3, 5.5, 8.5, 10, 12, 14, 15, 17));

-- Profil księgowy JDG (panel administratora): te same formy opodatkowania.
ALTER TABLE public.accounting_profiles DROP CONSTRAINT IF EXISTS accounting_profiles_taxation_form_check;
ALTER TABLE public.accounting_profiles ADD CONSTRAINT accounting_profiles_taxation_form_check CHECK (
  (taxation_form)::text IN ('ryczalt','kpir','karta_podatkowa','other','not_set',
                            'skala','liniowy','cit_19','cit_9','estonski_cit'));

COMMIT;

-- Sprawdzenie:
-- SELECT name, legal_form, tax_form, tax_form_legacy, accounting_records, ryczalt_rate FROM public.companies;
