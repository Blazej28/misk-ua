-- Wycofanie 096: usuwa moduł Leasingi (umowy i ich powiązania z fakturami).
-- Faktury z KSeF zostają (tracą tylko powiązanie z umową; przypięcie do auta — vehicle_id — zostaje).
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS lease_id;
DROP TABLE IF EXISTS public.leases;
