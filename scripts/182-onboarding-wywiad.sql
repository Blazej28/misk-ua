-- 182: Onboarding nowych firm z wywiadem MiSKI i raportem potrzeb klientów (port PL 175 + 182, wersja UA)
-- company_onboarding (opis działalności, rozmowa, tematy wywiadu, moduły „незабаром”, kod КВЕД w activity_code)
-- i onboarding_need_groups (grupy AI potrzeb dla /nimda/onboarding). Cofnięcie: 182-onboarding-wywiad-ROLLBACK.sql

create table if not exists public.company_onboarding (
  company_id text primary key references public.companies(id) on delete cascade,
  required boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed')),
  company_confirmed_at timestamptz,
  description text,
  conversation jsonb not null default '[]'::jsonb,
  analysis jsonb,
  suggested_modules jsonb,
  chosen_modules jsonb,
  shortcuts jsonb,
  suggestion_dismissed_at timestamptz,
  completed_at timestamptz,
  completed_by text,
  modules_changed_at timestamptz,
  modules_changed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.company_onboarding add column if not exists interview jsonb;
alter table public.company_onboarding add column if not exists module_wishes jsonb;
alter table public.company_onboarding add column if not exists activity_code text;

create index if not exists company_onboarding_status_idx on public.company_onboarding (status, updated_at desc);

alter table public.company_onboarding enable row level security;
revoke all on public.company_onboarding from anon, authenticated;

create table if not exists public.onboarding_need_groups (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  items_count integer not null default 0,
  groups jsonb not null default '[]'::jsonb,
  model text
);
alter table public.onboarding_need_groups enable row level security;
revoke all on public.onboarding_need_groups from anon, authenticated;
revoke all on sequence public.onboarding_need_groups_id_seq from anon, authenticated;

comment on table public.company_onboarding is 'Onboarding firmy (MISK-005): opis działalności, wywiad AI, analiza, moduły proponowane i wybrane, moduły „wkrótce”';
comment on table public.onboarding_need_groups is 'Grupy AI potrzeb klientów z onboardingu i ankiety (raport superadmina)';
