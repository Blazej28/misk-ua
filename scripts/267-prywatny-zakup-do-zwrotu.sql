-- 267: prywatny zakup na fakturze firmy (np. kartą służbową) – nie idzie w koszty, osoba oddaje pieniądze firmie.
-- Faktury → Zakupy → znaczek płatności albo „⋯” → „Prywatny zakup – do zwrotu firmie”.
-- private_status: owed = osoba ma oddać firmie, settled = oddała; NULL = zwykły zakup.
-- private_by: czyj zakup (klucz jak refund_to: u:/e:/w:/p:).
-- Trigger pilnuje, żeby prywatny zakup nigdy nie był zaksięgowany jako koszt (KPiR, rejestr VAT, księga główna).
-- Idempotentne.

ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS private_status text,
  ADD COLUMN IF NOT EXISTS private_by text,
  ADD COLUMN IF NOT EXISTS private_marked_at timestamptz,
  ADD COLUMN IF NOT EXISTS private_marked_by uuid,
  ADD COLUMN IF NOT EXISTS private_settled_at date;

ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_private_status_check;
ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_private_status_check
  CHECK (private_status IS NULL OR private_status IN ('owed', 'settled'));

ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_private_by_check;
ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_private_by_check
  CHECK (private_by IS NULL OR private_by ~ '^[uewp]:[A-Za-z0-9_-]{1,64}$');

CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_private
  ON public.ksef_imported_invoices (company_id, private_status)
  WHERE private_status IS NOT NULL;

CREATE OR REPLACE FUNCTION public.misk_private_purchase_not_booked()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.private_status IS NOT NULL THEN
    NEW.booking_type := 'none';
    NEW.kpir_category := NULL;
    NEW.booking_date := NULL;
    NEW.booked_at := NULL;
    NEW.booked_by := NULL;
    NEW.vat_deduction := NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.misk_private_purchase_not_booked() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_private_purchase_not_booked ON public.ksef_imported_invoices;
CREATE TRIGGER trg_private_purchase_not_booked
  BEFORE INSERT OR UPDATE ON public.ksef_imported_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.misk_private_purchase_not_booked();
