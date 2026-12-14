-- Wycofanie 277: usuwa własne role. Osoby zachowują rolę bazową i uprawnienia, które miały (zapisane w company_users).
BEGIN;
ALTER TABLE public.company_invitations DROP COLUMN IF EXISTS custom_role_id;
ALTER TABLE public.company_users DROP COLUMN IF EXISTS custom_role_id;
DROP TABLE IF EXISTS public.company_custom_roles;
COMMIT;
