-- 054: faktura dwujęzyczna (polski + niemiecki)
--  * invoice_settings.invoice_language: domyślny język nowych faktur firmy ('pl' albo 'pl-de')
--  * sales_invoices.doc_language: język konkretnej faktury (zapamiętany na fakturze)
-- Nie zmienia istniejących danych (wszystkie faktury zostają po polsku).
-- Wycofanie: scripts/054-faktura-dwujezyczna-ROLLBACK.sql
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS invoice_language text NOT NULL DEFAULT 'pl';
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS doc_language text NOT NULL DEFAULT 'pl';
