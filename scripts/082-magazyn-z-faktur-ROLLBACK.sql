-- Wycofanie 082: usuwa magazyn z faktur (pozycje, ruchy, przejrzane faktury). Faktury KSeF zostają bez zmian.
BEGIN;
DROP TABLE IF EXISTS public.warehouse_moves;
DROP TABLE IF EXISTS public.warehouse_scans;
DROP TABLE IF EXISTS public.warehouse_items;
COMMIT;
