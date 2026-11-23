-- 027: plik polisy i potwierdzenie płatności w „Moje polisy”.
-- Tylko nowe kolumny (puste dla istniejących polis). Wycofanie: scripts/027-polisy-pliki-platnosci-ROLLBACK.sql
BEGIN;
ALTER TABLE public.insurance_policies
  ADD COLUMN IF NOT EXISTS document_name TEXT,
  ADD COLUMN IF NOT EXISTS payment_confirmation_url TEXT,
  ADD COLUMN IF NOT EXISTS payment_confirmation_name TEXT,
  ADD COLUMN IF NOT EXISTS payment_confirmed_at TIMESTAMPTZ;
COMMIT;
