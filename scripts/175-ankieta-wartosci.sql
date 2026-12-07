-- UA · baza misk-ua · migracja 175 · MISK-006 ankieta wartości produktu (анкета цінності продукту)
-- Licznik aktywnego czasu właściciela firmy (tylko konta demo i tryb testowy) i jedna ankieta na osobę
-- po 5 godzinach aktywnego korzystania. Czyta i pisze tylko serwer (service_role); RLS bez polityk.
-- Statystyki: panel superadmina /nimda/ankieta-wartosci. Wycofanie: scripts/175-ankieta-wartosci-ROLLBACK.sql
-- Skrypt jest idempotentny.
-- Wymaga schematu aplikacji (tabele users, companies). Baza misk-ua 7.12.2026 była jeszcze pusta – uruchomić po schemacie.

begin;

create table if not exists public.value_survey (
  user_id text primary key references public.users(id) on delete cascade,
  company_id text references public.companies(id) on delete set null,
  mode text not null default 'demo' check (mode in ('demo', 'test')),
  active_seconds integer not null default 0,
  next_show_seconds integer not null default 18000,   -- 5 h; „Później” przesuwa o 1 h aktywnego czasu
  last_ping_at timestamptz,
  first_shown_at timestamptz,
  dismiss_count integer not null default 0,
  completed_at timestamptz,                             -- wypełniona = nigdy więcej nie pokazujemy
  overall_score smallint check (overall_score between 1 and 10),
  module_scores jsonb not null default '{}'::jsonb,     -- {"invoices": 4, ...} skala 1–5
  valuable_features text[] not null default '{}',
  valuable_other text,
  price_app numeric(12,2) check (price_app is null or price_app >= 0),
  price_with_accounting numeric(12,2) check (price_with_accounting is null or price_with_accounting >= 0),
  currency text not null default 'UAH',
  missing text,
  dream_feature text,
  industry_key text,
  industry_source text check (industry_source is null or industry_source in ('pkd', 'answer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists value_survey_completed on public.value_survey (completed_at);
alter table public.value_survey enable row level security;
revoke all on public.value_survey from anon, authenticated;

-- Grupy podobnych propozycji (AI) – ostatnie grupowanie widoczne w panelu superadmina
create table if not exists public.value_survey_ai_groups (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  answers_count integer not null default 0,
  groups jsonb not null default '[]'::jsonb,
  model text
);
alter table public.value_survey_ai_groups enable row level security;
revoke all on public.value_survey_ai_groups from anon, authenticated;
revoke all on sequence public.value_survey_ai_groups_id_seq from anon, authenticated;

-- Dodaje aktywne sekundy (atomowo). Nie dolicza po wypełnieniu ankiety.
create or replace function public.value_survey_add_seconds(p_user text, p_company text, p_mode text, p_seconds integer)
returns public.value_survey
language sql
security invoker
set search_path = public
as $$
  insert into public.value_survey (user_id, company_id, mode, active_seconds, last_ping_at)
  values (p_user, p_company, p_mode, greatest(p_seconds, 0), now())
  on conflict (user_id) do update
    set active_seconds = case when public.value_survey.completed_at is null
                              then public.value_survey.active_seconds + greatest(excluded.active_seconds, 0)
                              else public.value_survey.active_seconds end,
        company_id = coalesce(excluded.company_id, public.value_survey.company_id),
        mode = excluded.mode,
        last_ping_at = now(),
        updated_at = now()
  returning *;
$$;
revoke all on function public.value_survey_add_seconds(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.value_survey_add_seconds(text, text, text, integer) to service_role;

commit;

-- Sprawdzenie:
-- select count(*) from public.value_survey;
