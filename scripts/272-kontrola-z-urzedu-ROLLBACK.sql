-- Wycofanie 272: usuwa listy kontroli z urzędu (dokumenty firmy zostają bez zmian).
BEGIN;
DROP TABLE IF EXISTS public.authority_inspections;
COMMIT;
