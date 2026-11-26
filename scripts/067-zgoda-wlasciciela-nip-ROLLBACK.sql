-- Wycofanie 067
drop index if exists public.companies_nip_active_unique;
alter table public.company_invitations drop constraint if exists company_invitations_role_check;
update public.company_invitations set role = 'company_admin' where role = 'company_owner';
alter table public.company_invitations add constraint company_invitations_role_check
  check (role = any (array['company_admin','accountant','hr','invoicer','viewer']));
