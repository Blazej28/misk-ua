-- 018: nowa rola „Kadry” (hr) w zespole firmy.
-- Dopuszcza wartość 'hr' w company_users.role i company_invitations.role.
-- Zmiana tylko dodaje dozwoloną wartość; istniejące wiersze się nie zmieniają.

BEGIN;

ALTER TABLE public.company_users DROP CONSTRAINT IF EXISTS company_users_role_check;
ALTER TABLE public.company_users ADD CONSTRAINT company_users_role_check
  CHECK (role IN ('company_owner', 'company_admin', 'accountant', 'hr', 'invoicer', 'viewer'));

ALTER TABLE public.company_invitations DROP CONSTRAINT IF EXISTS company_invitations_role_check;
ALTER TABLE public.company_invitations ADD CONSTRAINT company_invitations_role_check
  CHECK (role IN ('company_admin', 'accountant', 'hr', 'invoicer', 'viewer'));

COMMIT;

-- Wycofanie (tylko gdy nikt nie ma roli 'hr'):
-- ALTER TABLE public.company_users DROP CONSTRAINT company_users_role_check;
-- ALTER TABLE public.company_users ADD CONSTRAINT company_users_role_check
--   CHECK (role IN ('company_owner', 'company_admin', 'accountant', 'invoicer', 'viewer'));
-- ALTER TABLE public.company_invitations DROP CONSTRAINT company_invitations_role_check;
-- ALTER TABLE public.company_invitations ADD CONSTRAINT company_invitations_role_check
--   CHECK (role IN ('company_admin', 'accountant', 'invoicer', 'viewer'));
