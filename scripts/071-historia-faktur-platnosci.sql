-- 071: historia faktur z innego programu razem z płatnościami i kaucjami + „Fakturuję tylko w MiSKA”.
-- Tylko dodaje kolumny i poszerza warunki, nie zmienia istniejących danych.
-- Wycofanie: scripts/071-historia-faktur-platnosci-ROLLBACK.sql
--
-- archived_invoices            — status płatności, wpłaty i kaucja faktur przeniesionych z poprzedniego programu
-- sales_invoice_payments       — wpłaty mogą dotyczyć faktury z archiwum (archived_invoice_id); źródło 'import'
-- ksef_imported_invoices       — import_batch_id: kaucję ustawił import (żeby dało się go cofnąć)
-- invoice_settings             — only_this_app: firma fakturuje tylko w MiSKA (od only_this_app_since)
BEGIN;

ALTER TABLE public.archived_invoices
  ADD COLUMN IF NOT EXISTS ksef_number TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS payment_status TEXT,
  ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS paid_at DATE,
  ADD COLUMN IF NOT EXISTS retention_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS retention_due_date DATE,
  ADD COLUMN IF NOT EXISTS retention_released_at DATE;

ALTER TABLE public.sales_invoice_payments
  ADD COLUMN IF NOT EXISTS archived_invoice_id UUID REFERENCES public.archived_invoices(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS import_batch_id UUID;
ALTER TABLE public.sales_invoice_payments DROP CONSTRAINT IF EXISTS sales_invoice_payments_one_invoice;
ALTER TABLE public.sales_invoice_payments
  ADD CONSTRAINT sales_invoice_payments_one_invoice CHECK (num_nonnulls(invoice_id, ksef_invoice_id, archived_invoice_id) = 1);
ALTER TABLE public.sales_invoice_payments DROP CONSTRAINT IF EXISTS sales_invoice_payments_source_check;
ALTER TABLE public.sales_invoice_payments
  ADD CONSTRAINT sales_invoice_payments_source_check CHECK (source IN ('manual', 'bank_file', 'bank_api', 'import'));
CREATE INDEX IF NOT EXISTS idx_sip_archived ON public.sales_invoice_payments(archived_invoice_id) WHERE archived_invoice_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sip_import_batch ON public.sales_invoice_payments(import_batch_id) WHERE import_batch_id IS NOT NULL;

ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS import_batch_id UUID;

ALTER TABLE public.invoice_settings
  ADD COLUMN IF NOT EXISTS only_this_app BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS only_this_app_since DATE;

COMMIT;
