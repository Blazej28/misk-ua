-- 027: termin płatności faktur zakupowych i codzienne zestawienie „do zapłaty”.
--  * ksef_imported_invoices.due_date: termin płatności (z XML KSeF albo wpisany ręcznie),
--  * ksef_imported_invoices.due_date_checked_at: kiedy sprawdzono XML (żeby nie pobierać go codziennie od nowa),
--  * uzupełnienie terminów z XML, który już jest w bazie,
--  * client_notifications.type: dopuszcza 'payment_due'.
-- Tylko dodawanie kolumn, indeksu i rozszerzenie listy typów: nic nie jest usuwane.
-- Wycofanie: scripts/027-terminy-faktur-zakupowych-ROLLBACK.sql
BEGIN;

ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS due_date DATE,
  ADD COLUMN IF NOT EXISTS due_date_checked_at TIMESTAMPTZ;

-- Najwcześniejszy <Termin> z sekcji <TerminPlatnosci> w zapisanym XML
UPDATE public.ksef_imported_invoices i
SET due_date = t.d, due_date_checked_at = now()
FROM (
  SELECT id, min(m[1]::date) AS d
  FROM public.ksef_imported_invoices,
       LATERAL regexp_matches(xml_content, '<TerminPlatnosci>\s*<Termin>(\d{4}-\d{2}-\d{2})</Termin>', 'g') AS m
  WHERE xml_content IS NOT NULL
  GROUP BY id
) t
WHERE i.id = t.id AND i.due_date IS NULL;

UPDATE public.ksef_imported_invoices
SET due_date_checked_at = now()
WHERE xml_content IS NOT NULL AND due_date_checked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ksef_imported_due
  ON public.ksef_imported_invoices(company_id, due_date)
  WHERE due_date IS NOT NULL;

ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check
  CHECK (type IN ('missing_documents', 'document_received', 'reminder', 'system', 'retention_reminder',
                  'bank_uncovered', 'tax_due', 'tax_missing_info', 'policy_reminder', 'payment_due'));

COMMIT;
