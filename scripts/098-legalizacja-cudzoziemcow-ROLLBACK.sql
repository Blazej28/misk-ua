-- Wycofanie 098: usuwa kolumny legalizacji cudzoziemców z kartoteki (wpisane obywatelstwa i daty przepadną).
BEGIN;
ALTER TABLE public.attendance_workers
  DROP COLUMN IF EXISTS citizenship,
  DROP COLUMN IF EXISTS stay_basis,
  DROP COLUMN IF EXISTS stay_valid_until,
  DROP COLUMN IF EXISTS work_basis,
  DROP COLUMN IF EXISTS work_valid_until,
  DROP COLUMN IF EXISTS legal_reminder_month_sent_at,
  DROP COLUMN IF EXISTS legal_reminder_week_sent_at;
COMMIT;
