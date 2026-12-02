-- 129: link do płatności na fakturze sprzedaży
--  * sales_invoices.payment_link: na fakturze (podgląd, PDF, e-mail) jest link „Zapłać” i kod QR do przelewu
-- Nie zmienia istniejących faktur (domyślnie bez linku).
-- Wycofanie: scripts/129-link-do-platnosci-ROLLBACK.sql
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS payment_link boolean NOT NULL DEFAULT false;
