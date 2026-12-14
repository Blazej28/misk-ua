-- ROLLBACK: planowane nieobecności
BEGIN;
DROP TABLE IF EXISTS public.planned_absences;
COMMIT;
