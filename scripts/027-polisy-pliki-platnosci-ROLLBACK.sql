-- Wycofanie 027. UWAGA: usuwa powiązania polis z potwierdzeniami płatności (same pliki zostają w Blob).
BEGIN;
ALTER TABLE public.insurance_policies
  DROP COLUMN IF EXISTS document_name,
  DROP COLUMN IF EXISTS payment_confirmation_url,
  DROP COLUMN IF EXISTS payment_confirmation_name,
  DROP COLUMN IF EXISTS payment_confirmed_at;
COMMIT;
