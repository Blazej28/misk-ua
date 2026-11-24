-- Wycofanie 048: usuwa stan podpisu umów i znacznik „skan podpisanej”. Pliki umów zostają.
BEGIN;
DROP INDEX IF EXISTS public.attendance_workers_sign_pending_idx;
ALTER TABLE public.attendance_workers DROP CONSTRAINT IF EXISTS attendance_workers_contract_sign_status_check;
ALTER TABLE public.attendance_workers
  DROP COLUMN IF EXISTS contract_sign_status,
  DROP COLUMN IF EXISTS contract_sign_since,
  DROP COLUMN IF EXISTS contract_sign_reminder_sent_at;
ALTER TABLE public.attendance_worker_documents DROP COLUMN IF EXISTS signed;
COMMIT;
