-- 098: legalizacja pobytu i pracy cudzoziemców w kartotece Kadr (/hr/legalizacja)
--  * attendance_workers: obywatelstwo (kod państwa), podstawa pobytu i pracy (klucze z lib/hr/legalization/data.ts),
--    daty ważności oraz znaczniki wysłanych przypomnień (30 i 7 dni przed końcem pobytu lub prawa do pracy)
-- Nie zmienia istniejących danych. Wycofanie: scripts/098-legalizacja-cudzoziemcow-ROLLBACK.sql
BEGIN;

ALTER TABLE public.attendance_workers
  ADD COLUMN IF NOT EXISTS citizenship text,
  ADD COLUMN IF NOT EXISTS stay_basis text,
  ADD COLUMN IF NOT EXISTS stay_valid_until date,
  ADD COLUMN IF NOT EXISTS work_basis text,
  ADD COLUMN IF NOT EXISTS work_valid_until date,
  ADD COLUMN IF NOT EXISTS legal_reminder_month_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS legal_reminder_week_sent_at timestamptz;

COMMIT;
