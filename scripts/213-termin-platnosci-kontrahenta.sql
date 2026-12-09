-- 213: indywidualny termin płatności kontrahenta (z umowy), np. „do 18. dnia → 3. dzień 2. miesiąca, po 18. → 3. dzień 3. miesiąca”.
--   Nowa tabela, nie zmienia istniejących danych ani faktur. Bez wpisu kontrahent ma zwykłe „X dni” z Ustawień faktur.
--   Wycofanie: 213-termin-platnosci-kontrahenta-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.contractor_payment_terms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  -- klucz jak na liście Kontrahenci: nip:cyfry / tax:identyfikator / name:nazwa
  contractor_key TEXT NOT NULL,
  contractor_name TEXT,
  -- {"kind":"days","days":60} albo {"kind":"cutoff","cutoff_day":18,"pay_day":3,"months_before":2,"months_after":3,"weekend_to_monday":false}
  rule JSONB NOT NULL,
  note TEXT,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT contractor_payment_terms_kind_check CHECK (rule->>'kind' IN ('days', 'cutoff')),
  CONSTRAINT contractor_payment_terms_uq UNIQUE (company_id, contractor_key)
);

-- Tylko serwer (klucz service role): RLS bez polityk
ALTER TABLE public.contractor_payment_terms ENABLE ROW LEVEL SECURITY;

COMMIT;
