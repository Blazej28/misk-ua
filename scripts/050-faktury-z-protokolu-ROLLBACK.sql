-- Wycofanie 050. Szkice faktur zostają (bez danych protokołu); znikają tylko oczekujące potwierdzenia z WhatsAppa.
BEGIN;
DROP TABLE IF EXISTS public.whatsapp_pending_invoices;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS source_protocol;
COMMIT;
