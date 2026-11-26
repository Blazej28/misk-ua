-- Wycofanie 063: usuwa konta prywatne, ich dokumenty i zeznania prywatne (zeznania firmowe zostają)
BEGIN;
DROP TABLE IF EXISTS public.personal_tax_documents;
DROP TABLE IF EXISTS public.user_notices;
DROP TABLE IF EXISTS public.personal_accounts;
DELETE FROM public.tax_returns WHERE company_id IS NULL;
ALTER TABLE public.tax_returns DROP CONSTRAINT IF EXISTS tax_returns_owner_chk;
DROP INDEX IF EXISTS public.idx_tax_returns_user_year;
ALTER TABLE public.tax_returns DROP COLUMN IF EXISTS user_id;
ALTER TABLE public.tax_returns ALTER COLUMN company_id SET NOT NULL;
COMMIT;
