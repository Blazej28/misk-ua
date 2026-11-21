-- Wycofanie 023: usuwa kolumny dodane do documents (projekt, kwota, płatność, polisa).
-- Uwaga: przypisania dokumentów do projektów i płatności zostaną utracone.
DROP INDEX IF EXISTS public.idx_documents_project_id;
DROP INDEX IF EXISTS public.idx_documents_bank_transaction_id;
DROP INDEX IF EXISTS public.idx_documents_insurance_policy_id;
ALTER TABLE public.documents
  DROP COLUMN IF EXISTS project_id,
  DROP COLUMN IF EXISTS amount,
  DROP COLUMN IF EXISTS currency,
  DROP COLUMN IF EXISTS doc_date,
  DROP COLUMN IF EXISTS counterparty,
  DROP COLUMN IF EXISTS bank_transaction_id,
  DROP COLUMN IF EXISTS insurance_policy_id;
