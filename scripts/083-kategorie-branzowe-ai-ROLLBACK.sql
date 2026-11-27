-- Cofnięcie 083: usuwa znaczniki AI i informację o zestawie branżowym. Kategorie i przypisania na fakturach zostają.
DROP INDEX IF EXISTS public.ksef_imported_invoices_ai_category_queue_idx;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS category_ai_checked_at;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS category_ai;
ALTER TABLE public.companies DROP COLUMN IF EXISTS ai_categorize;
ALTER TABLE public.companies DROP COLUMN IF EXISTS category_template;
