-- Wycofanie 085: usuwa powiązania „ten sam, inaczej opisany”. Połączone już ruchy zostają przy pozycji docelowej;
-- przy kolejnym przeglądzie faktur nowe dostawy z dawnym opisem utworzą znów osobną pozycję.
BEGIN;
DROP TABLE IF EXISTS public.warehouse_item_aliases;
COMMIT;
