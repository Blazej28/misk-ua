-- 030: numer rejestrowy BDO firmy w ustawieniach faktur (drukowany na fakturze i wysyłany do KSeF).
-- Kolumna jest opcjonalna, więc stary kod działa bez zmian.
BEGIN;
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS bdo_number text;
COMMENT ON COLUMN public.invoice_settings.bdo_number IS 'Numer rejestrowy BDO (9 cyfr), z rejestru BDO po NIP';
COMMIT;
