-- UA · baza misk-ua · ROLLBACK migracji 184 (księgowa udostępnia firmę innym księgowym)
-- Księgowe, którym udostępniono dostęp, ZOSTAJĄ w firmie jako zwykłe księgowe (znika tylko informacja, kto udostępnił).
begin;
drop index if exists public.company_invitations_shared_by_idx;
alter table public.company_invitations drop column if exists shared_by;
drop index if exists public.company_users_shared_by_idx;
alter table public.company_users drop constraint if exists company_users_share_status_check;
alter table public.company_users
  drop column if exists share_decided_at,
  drop column if exists share_status,
  drop column if exists shared_by;
commit;
