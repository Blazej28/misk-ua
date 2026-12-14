-- ROLLBACK: potwierdzenie właściciela firmy (NIP)
BEGIN;
DROP INDEX IF EXISTS public.companies_owner_unverified_idx;
ALTER TABLE public.companies DROP COLUMN IF EXISTS owner_verified_note;
ALTER TABLE public.companies DROP COLUMN IF EXISTS owner_verified_method;
ALTER TABLE public.companies DROP COLUMN IF EXISTS owner_verified_at;
COMMIT;
