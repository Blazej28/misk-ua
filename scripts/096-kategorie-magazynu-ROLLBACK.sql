-- Wycofanie 096: usuwa własne listy kategorii magazynu. Kategorie przypisane pozycjom (warehouse_items.category) zostają,
-- magazyn wraca do domyślnych kategorii wg branży.
BEGIN;
DROP TABLE IF EXISTS public.warehouse_categories;
COMMIT;
