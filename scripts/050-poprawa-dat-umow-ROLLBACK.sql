-- Wycofanie 050: przywraca daty i znacznik „ważne” umów oraz stan powiadomień z kopii.
BEGIN;
UPDATE public.attendance_worker_documents d SET ai_deadline = b.ai_deadline, important = b.important
  FROM public.backup_050_worker_documents b WHERE b.id = d.id;
UPDATE public.client_notifications n SET status = b.status
  FROM public.backup_050_notifications b WHERE b.id = n.id;
COMMIT;
-- Po sprawdzeniu można usunąć kopie: DROP TABLE public.backup_050_worker_documents, public.backup_050_notifications;
