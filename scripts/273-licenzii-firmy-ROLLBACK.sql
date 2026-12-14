-- ROLLBACK: licencje firmy (dokumenty z rodzajem „Licencja” zostają w Moich dokumentach)
BEGIN;
DROP TABLE IF EXISTS public.company_licenses;
COMMIT;
