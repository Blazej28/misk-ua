-- Wycofanie 027. Usuwa tabele umów i rozpisań potrąceń.
-- Wpłaty-kompensaty utworzone z rozpisania (sales_invoice_payments, method 'compensation')
-- oraz kwoty kaucji na fakturach zostają bez zmian. Pliki umów zostają w magazynie invoice-attachments/contracts/.
BEGIN;
DROP TABLE IF EXISTS public.invoice_deductions;
DROP TABLE IF EXISTS public.project_contracts;
COMMIT;
