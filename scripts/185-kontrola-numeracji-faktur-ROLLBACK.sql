-- ROLLBACK 185 (UA, baza misk-ua): usuwa tabele kontroli numeracji faktur (historia kontroli i wyjaśnione pozycje).
-- Kod działa bez tabel (kontrola bez historii i bez „Wyjaśnione”), więc kolejność wycofania jest dowolna.
BEGIN;

DROP TABLE IF EXISTS public.invoice_numbering_dismissed;
DROP TABLE IF EXISTS public.invoice_numbering_checks;

COMMIT;
