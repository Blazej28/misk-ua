ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_margin_procedure_chk;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS margin_procedure;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS self_billing;
