-- Wycofanie 096: usuwa umowy leasingu aut i ich powiązania z fakturami.
-- Faktury z KSeF zostają (tracą tylko powiązanie z umową; przypięcie do auta — vehicle_id — zostaje).
BEGIN;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS vehicle_lease_id;
DROP TABLE IF EXISTS public.vehicle_leases;
COMMIT;
