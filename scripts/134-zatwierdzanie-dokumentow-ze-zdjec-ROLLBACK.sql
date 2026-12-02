-- Wycofanie 134: zakupy ze zdjęć czekające na zatwierdzenie wracają do dawnego działania (zaksięgowane jako koszt
-- wg daty wystawienia), alarmy za rozliczone okresy są usuwane.
UPDATE public.ksef_imported_invoices
   SET booking_type = 'cost', booking_date = issue_date, booked_at = now(), status = 'processed'
 WHERE photo_review_status = 'pending' AND booking_type = 'none';
DROP TABLE IF EXISTS public.late_document_alerts;
DROP INDEX IF EXISTS public.idx_ksef_imported_invoices_photo_review;
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_photo_review_status_check;
ALTER TABLE public.ksef_imported_invoices
  DROP COLUMN IF EXISTS photo_review_status,
  DROP COLUMN IF EXISTS photo_reviewed_at,
  DROP COLUMN IF EXISTS photo_reviewed_by,
  DROP COLUMN IF EXISTS photo_doubts;
ALTER TABLE public.documents
  DROP COLUMN IF EXISTS photo_draft_at,
  DROP COLUMN IF EXISTS photo_draft_error,
  DROP COLUMN IF EXISTS photo_reviewed_at,
  DROP COLUMN IF EXISTS photo_reviewed_by,
  DROP COLUMN IF EXISTS photo_doubts;
