-- Wycofanie 131: obieg podpisu umów Profilem Zaufanym (pliki zostają, znika tylko informacja o podpisach i linki dla pracowników)
DROP INDEX IF EXISTS public.idx_attendance_worker_documents_share_token;
ALTER TABLE public.attendance_worker_documents
  DROP COLUMN IF EXISTS share_expires_at,
  DROP COLUMN IF EXISTS share_token,
  DROP COLUMN IF EXISTS signed_from_id,
  DROP COLUMN IF EXISTS e_signatures;
