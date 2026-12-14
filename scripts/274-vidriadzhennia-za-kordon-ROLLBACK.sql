-- ROLLBACK: delegowanie pracowników za granicę (A1 i zgłoszenia)
BEGIN;
DROP TABLE IF EXISTS public.hr_postings;
COMMIT;
