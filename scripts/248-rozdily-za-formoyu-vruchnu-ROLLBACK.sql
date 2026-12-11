-- ROLLBACK 248: прибирає ручні увімкнення розділів (меню знову лише за формою фірми)
ALTER TABLE public.companies DROP COLUMN IF EXISTS scope_sections_on;
