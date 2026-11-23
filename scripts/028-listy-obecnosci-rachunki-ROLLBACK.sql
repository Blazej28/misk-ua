-- Wycofanie 028. Usuwa kartotekę zleceniobiorców i zapisane zestawienia miesięcy list obecności.
BEGIN;
DROP TABLE IF EXISTS public.attendance_months;
DROP TABLE IF EXISTS public.attendance_workers;
COMMIT;
