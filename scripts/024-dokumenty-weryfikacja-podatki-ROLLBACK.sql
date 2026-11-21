-- Wycofanie 024: usuwa znaczniki weryfikacji i przypisanie do „Podatki i ZUS”.
DROP INDEX IF EXISTS public.idx_documents_tax_authority;
DROP INDEX IF EXISTS public.idx_documents_to_verify;
ALTER TABLE public.documents
  DROP COLUMN IF EXISTS verification_status,
  DROP COLUMN IF EXISTS verification_note,
  DROP COLUMN IF EXISTS tax_authority;
