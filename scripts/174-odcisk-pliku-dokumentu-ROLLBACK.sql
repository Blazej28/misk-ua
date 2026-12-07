-- ROLLBACK 174: usuwa odcisk pliku dokumentu (aplikacja wraca do sprawdzania dubli po nazwie i rozmiarze)
BEGIN;

DROP INDEX IF EXISTS public.documents_company_file_sha256_idx;
ALTER TABLE public.documents DROP COLUMN IF EXISTS file_sha256;

COMMIT;
