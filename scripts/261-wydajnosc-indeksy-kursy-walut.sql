-- 261: wydajność (12.12.2026) – indeks pod sprawdzanie brakujących kursów walut faktur pobranych (ksef_imported_invoices)
-- ensureKsefExchangeRates() woła się przy każdym otwarciu list faktur, pulpitu miesiąca, KPiR i rejestrów VAT
-- (w wersji PL ok. 2,5 tys. razy w 3 tygodnie, średnio 34 ms, czytało przy tym całe XML-e faktur).
-- Indeks częściowy (firma, waluta) tylko dla faktur bez kursu: warunek „waluta inna niż PLN” sprawdza się w samym indeksie,
-- bez czytania wierszy faktur (z XML-ami). Warunki indeksu bez stałych, żeby działał też przy planach z parametrami.
-- Do tego usunięcie zdublowanego indeksu (doradca Supabase: ai_answers_created_idx = idx_ai_assistant_answers_created).
-- Bez zmian danych. Wycofanie: 261-wydajnosc-indeksy-kursy-walut-ROLLBACK.sql

CREATE INDEX IF NOT EXISTS ksef_imported_invoices_rate_missing_idx
  ON public.ksef_imported_invoices (company_id, currency)
  WHERE exchange_rate IS NULL AND currency IS NOT NULL AND issue_date IS NOT NULL;

DROP INDEX IF EXISTS public.ai_answers_created_idx;
