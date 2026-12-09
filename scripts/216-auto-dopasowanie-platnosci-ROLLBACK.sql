-- ROLLBACK UA 216: usuwa znaczek auto-dopasowania (dopasowania do faktur zostają).
BEGIN;
ALTER TABLE public.bank_transactions
  DROP COLUMN IF EXISTS auto_match_blocked,
  DROP COLUMN IF EXISTS auto_matched_at;
COMMIT;
