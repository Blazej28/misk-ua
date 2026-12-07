-- Wycofanie 173: usuwa historię statusów i nowe kolumny dokumentów (pytania księgowej / odpowiedzi klientów przepadną).
-- Statusy w documents.status zostają (stara wersja aplikacji pokazuje nieznany status jako tekst).
-- Najpierw wycofaj kod (poprzednie wdrożenie w Vercel); nowa wersja działa też bez tej migracji (bez historii i notatek).
BEGIN;
DROP TABLE IF EXISTS public.document_status_history;
DROP INDEX IF EXISTS public.idx_documents_company_status;
ALTER TABLE public.documents
  DROP COLUMN IF EXISTS status_note,
  DROP COLUMN IF EXISTS status_changed_at,
  DROP COLUMN IF EXISTS status_changed_by;
COMMIT;
