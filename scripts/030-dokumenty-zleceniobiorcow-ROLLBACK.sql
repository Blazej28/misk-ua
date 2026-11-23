-- Wycofanie 030. Usuwa listę dokumentów zleceniobiorców i znaczniki przypomnień.
-- Same pliki zostają w magazynie invoice-attachments pod hr/.
BEGIN;
DROP TABLE IF EXISTS public.attendance_worker_documents;
ALTER TABLE public.attendance_workers
  DROP COLUMN IF EXISTS contract_reminder_month_sent_at,
  DROP COLUMN IF EXISTS contract_reminder_week_sent_at;
COMMIT;
