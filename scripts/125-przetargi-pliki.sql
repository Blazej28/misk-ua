-- 125: Przetargi – pliki dodane przez firmę do przetargu (SWZ, przedmiar…), widoczne pod przetargiem i w ofercie z przetargu.
--   public_tender_marks.files: [{ path, name, mime, size, added_at }], pliki w magazynie invoice-attachments/<firma>/tenders/<przetarg>/
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 125-przetargi-pliki-ROLLBACK.sql
ALTER TABLE public.public_tender_marks ADD COLUMN IF NOT EXISTS files jsonb NOT NULL DEFAULT '[]'::jsonb;
