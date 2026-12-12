-- ROLLBACK: uczenie MiSKi z decyzji (etap 1)
DROP TRIGGER IF EXISTS ksef_imported_invoices_miska_learning ON public.ksef_imported_invoices;
DROP FUNCTION IF EXISTS public.miska_learning_category();
DROP TABLE IF EXISTS public.miska_learning_events;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS category_source;
DROP FUNCTION IF EXISTS public.miska_refresh_learned_patterns(integer);
DROP TABLE IF EXISTS public.miska_learned_patterns;
