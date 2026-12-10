-- Wycofanie 238: usuwa udostępnienia skrzynek i kolumny is_private / company_id.
-- Skrzynki prywatne zostaną potem pokazane w firmowej Poczcie właściciela (jako zwykłe skrzynki osoby).
DROP TABLE IF EXISTS public.mail_account_members;
ALTER TABLE public.mail_accounts DROP COLUMN IF EXISTS company_id;
ALTER TABLE public.mail_accounts DROP COLUMN IF EXISTS is_private;
