-- Wycofanie 039: usuwa pojazdy, ich tankowania i serwisy oraz przypisania kosztów do aut.
-- Faktury, dokumenty i polisy zostają (tracą tylko powiązanie z autem). Zdjęcia w Blob zostają.
BEGIN;
ALTER TABLE public.insurance_policies DROP COLUMN IF EXISTS vehicle_id;
ALTER TABLE public.documents DROP COLUMN IF EXISTS vehicle_id;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS vehicle_id;
DROP TABLE IF EXISTS public.vehicle_events;
DROP TABLE IF EXISTS public.vehicles;
COMMIT;
