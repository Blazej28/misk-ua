-- Wycofanie 025. UWAGA: usuwa zaimportowane faktury archiwalne i kontrahentów RAZEM Z DANYMI.
-- Produkty zaimportowane do invoice_products zostają (to zwykłe produkty, można je usunąć w aplikacji).
-- Sprawdzenie przed wycofaniem:
--   SELECT 'archived_invoices', count(*) FROM public.archived_invoices UNION ALL SELECT 'invoice_contractors', count(*) FROM public.invoice_contractors;
BEGIN;
DROP TABLE IF EXISTS public.archived_invoices;
DROP TABLE IF EXISTS public.invoice_contractors;
COMMIT;
