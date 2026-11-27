-- 083: kategorie kosztów dopasowane do branży nowej firmy (wg PKD) i przypisywanie kategorii przez AI
-- do faktur zakupowych z KSeF. Firmy, które już mają kategorie, zostają bez zmian (ai_categorize = false).
-- Cofnięcie: scripts/083-kategorie-branzowe-ai-ROLLBACK.sql

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS category_template text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS ai_categorize boolean NOT NULL DEFAULT false;

ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS category_ai boolean NOT NULL DEFAULT false;
ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS category_ai_checked_at timestamptz;

-- Kolejka faktur zakupowych czekających na ocenę AI
CREATE INDEX IF NOT EXISTS ksef_imported_invoices_ai_category_queue_idx
  ON public.ksef_imported_invoices (company_id, issue_date DESC)
  WHERE subject_type = 'Subject2' AND category_id IS NULL AND category_ai_checked_at IS NULL;
