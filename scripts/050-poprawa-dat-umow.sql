-- 050: poprawa dat na kartach umów (Kadry → Dokumenty kadrowe)
-- AI wpisywało przy umowach jako „termin” najbliższy krok (np. zgłoszenie do ZUS = początek umowy + 7 dni),
-- więc karta pokazywała „termin minął”. Umowa dostaje teraz datę końca umowy z kartoteki i nie jest „pismem do obsługi”.
-- Powiadomienia wysłane o tych umowach jako „ważne pismo” oznaczamy jako przeczytane.
-- Kopia zmienianych wierszy: backup_050_*. Wycofanie: scripts/050-poprawa-dat-umow-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.backup_050_worker_documents AS
  SELECT d.id, d.ai_deadline, d.important FROM public.attendance_worker_documents d WHERE d.kind IN ('contract','annex');
CREATE TABLE IF NOT EXISTS public.backup_050_notifications AS
  SELECT n.id, n.status FROM public.client_notifications n
  WHERE n.type = 'document_received' AND n.metadata->>'kind' = 'hr_document'
    AND n.metadata->>'document_id' IN (SELECT id::text FROM public.attendance_worker_documents WHERE kind IN ('contract','annex'));
ALTER TABLE public.backup_050_worker_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_050_notifications ENABLE ROW LEVEL SECURITY;

UPDATE public.attendance_worker_documents d
   SET ai_deadline = w.contract_end, important = false
  FROM public.attendance_workers w
 WHERE w.id = d.worker_id AND d.kind IN ('contract','annex');

UPDATE public.client_notifications SET status = 'read'
 WHERE id IN (SELECT id FROM public.backup_050_notifications) AND status = 'unread';

COMMIT;
