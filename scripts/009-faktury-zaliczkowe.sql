-- ============================================================
-- 009: Faktura zaliczkowa (ZAL) i rozliczeniowa / końcowa (ROZ)
--   order_total       – wartość brutto całego zamówienia (ZAL)
--   advance_amount    – otrzymana zaliczka brutto (ZAL)
--   advance_invoices  – zaliczki rozliczane fakturą końcową (ROZ):
--                       [{id, number, issue_date, ksef_number, gross_total, vat_breakdown}]
-- Idempotentny.
-- ============================================================
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS order_total numeric(15,2);
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS advance_amount numeric(15,2);
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS advance_invoices jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE INDEX IF NOT EXISTS idx_sales_invoices_company_kind ON public.sales_invoices(company_id, kind);
