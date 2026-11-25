-- Wycofanie 057: usuwa kolumnę store_id i tabelę invoice_stores (faktury zostają bez zmian).
BEGIN;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS store_id;
DROP TABLE IF EXISTS public.invoice_stores;
COMMIT;
