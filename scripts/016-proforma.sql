-- ============================================================
-- 016: Faktura proforma
--   sales_invoices.kind dopuszcza 'PRO'
--   sales_invoices.proforma_id – faktura VAT utworzona z proformy
--   sales_invoices.converted_invoice_id – na proformie: faktura, w którą ją zamieniono
-- Idempotentny.
-- ============================================================
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_kind_check;
ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_kind_check
  CHECK (kind IN ('VAT', 'KOR', 'ZAL', 'ROZ', 'UPR', 'KOR_ZAL', 'KOR_ROZ', 'PRO'));
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS proforma_id uuid;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS converted_invoice_id uuid;
