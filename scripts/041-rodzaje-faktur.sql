-- Rodzaje faktur: samofakturowanie i procedura marży (FA(3): P_17, PMarzy)
ALTER TABLE public.sales_invoices
  ADD COLUMN IF NOT EXISTS self_billing boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS margin_procedure text;

ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_margin_procedure_chk;
ALTER TABLE public.sales_invoices
  ADD CONSTRAINT sales_invoices_margin_procedure_chk
  CHECK (margin_procedure IS NULL OR margin_procedure IN ('travel', 'used', 'art', 'antiques'));
