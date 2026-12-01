-- Cofnięcie 105: usuwa adresy firm do przekazywania faktur mailem i dziennik odebranych maili.
-- Dokumenty już zapisane z maili zostają w „Moich dokumentach” (source = 'email').
DROP TABLE IF EXISTS public.email_inbound_log;
DROP INDEX IF EXISTS public.uq_companies_invoice_inbox_token;
ALTER TABLE public.companies DROP COLUMN IF EXISTS invoice_inbox_token;
