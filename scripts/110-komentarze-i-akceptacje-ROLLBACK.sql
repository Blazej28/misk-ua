-- Cofnięcie 110 (usuwa komentarze i historię akceptacji – zrób kopię, jeśli są już dane)
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS approval_status, DROP COLUMN IF EXISTS approval_step, DROP COLUMN IF EXISTS approval_path_id;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS approval_status, DROP COLUMN IF EXISTS approval_step, DROP COLUMN IF EXISTS approval_path_id;
DROP TABLE IF EXISTS public.approval_events;
DROP TABLE IF EXISTS public.approval_paths;
DROP TABLE IF EXISTS public.record_comments;
