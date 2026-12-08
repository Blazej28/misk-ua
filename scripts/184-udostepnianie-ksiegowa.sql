-- UA · baza misk-ua · migracja 184: księgowa udostępnia firmę innym księgowym (jak PL 184)
-- Główna księgowa (zaproszona przez właściciela, shared_by IS NULL) daje dostęp innej księgowej.
-- Właściciel dostaje informację i może to potwierdzić (share_status = 'confirmed') albo cofnąć (usunięcie wiersza).
-- Wyłącznie zmiany addytywne. ROLLBACK: 184-udostepnianie-ksiegowa-ROLLBACK.sql
begin;

alter table public.company_users
  add column if not exists shared_by text references public.users(id) on delete set null,
  add column if not exists share_status text,
  add column if not exists share_decided_at timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'company_users_share_status_check') then
    alter table public.company_users
      add constraint company_users_share_status_check check (share_status is null or share_status in ('pending', 'confirmed'));
  end if;
end $$;

create index if not exists company_users_shared_by_idx
  on public.company_users (company_id, shared_by) where shared_by is not null;

alter table public.company_invitations
  add column if not exists shared_by text references public.users(id) on delete set null;

create index if not exists company_invitations_shared_by_idx
  on public.company_invitations (company_id, shared_by) where shared_by is not null;

commit;
