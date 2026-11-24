-- 052: kilka serii numeracji faktur w firmie (np. FMPP/…, OBE/…, …/MM/RRRR)
--  * sales_invoices.number_pattern: seria wybrana na fakturze (pusta = główna z Ustawień faktur)
--  * sales_invoices.number_series: licznik, z którego nadano numer (do zwolnienia numeru po usunięciu faktury)
-- Nie zmienia istniejących danych. Wycofanie: scripts/052-serie-numeracji-ROLLBACK.sql
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS number_pattern text;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS number_series text;
