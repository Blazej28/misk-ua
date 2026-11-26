-- Wycofanie 065: usuwa listę naszych księgowych i nadane dostępy do kont prywatnych
BEGIN;
DROP TABLE IF EXISTS public.personal_access_grants;
DROP TABLE IF EXISTS public.tax_advisors;
COMMIT;
