-- Wycofanie 099: usuwa moduł „Pracownicy na budowach” (pracownicy, przypisania i dziennik budowy).
-- Dokumenty zakupu utworzone z dziennika („Przenieś do kosztów”) zostają w Moich dokumentach.
ALTER TABLE public.companies ALTER COLUMN disabled_modules SET DEFAULT '{}'::text[];
UPDATE public.companies SET disabled_modules = array_remove(disabled_modules, 'site_workers') WHERE 'site_workers' = ANY (disabled_modules);
DROP TABLE IF EXISTS public.site_work_entries;
DROP TABLE IF EXISTS public.site_worker_assignments;
DROP TABLE IF EXISTS public.site_workers;
