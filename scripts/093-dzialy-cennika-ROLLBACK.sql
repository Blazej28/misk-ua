-- Cofnięcie 093: usuwa działy cennika i przypisania pozycji do działów.
-- Pozycje cennika, ceny i kategorie zostają bez zmian.
BEGIN;
DROP INDEX IF EXISTS public.idx_invoice_products_department;
ALTER TABLE public.invoice_products
  DROP COLUMN IF EXISTS department_ai,
  DROP COLUMN IF EXISTS department_id;
DROP TABLE IF EXISTS public.product_departments;
COMMIT;
