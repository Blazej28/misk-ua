-- UA 220: błędy, które zobaczyli użytkownicy (czerwone komunikaty, błędy strony), do podglądu w /nimda/bledy.
-- Zapisuje je serwer (POST /api/errors) kluczem serwisowym; przeglądarka nie ma dostępu do tabeli.
create table if not exists public.user_error_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id text,
  user_name text,
  company_id text,
  path text,
  source text not null default 'toast',
  message text not null,
  detail jsonb
);
create index if not exists user_error_events_created on public.user_error_events (created_at desc);
create index if not exists user_error_events_company on public.user_error_events (company_id, created_at desc);
alter table public.user_error_events enable row level security;
revoke all on public.user_error_events from anon, authenticated;
