-- Wycofanie 072: usuwa tabelę sprzedaży z kasy (skany raportów zostają w dokumentach).
BEGIN;
DROP TABLE IF EXISTS public.cash_register_reports;
COMMIT;
