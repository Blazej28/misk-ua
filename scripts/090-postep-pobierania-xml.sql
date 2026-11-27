-- 090 (2026-11-27): postęp pobierania treści (XML) faktur zakupowych z KSeF w /nimda.
-- 1) ksef_xml_runs: każdy przebieg pobierania (ręczny, nocny, ponowienie błędów) z licznikami,
--    stanem (running / stopping / done / stopped / limited / error), sygnałem życia i licznikami na firmę.
--    Panel odpytuje tę tabelę co kilka sekund, więc widać postęp na żywo.
-- 2) ksef_imported_invoices: powód ostatniego błędu pobierania XML i liczba prób; po 3 nieudanych
--    próbach faktura czeka na „Ponów błędy” zamiast blokować każdy przebieg.
-- Tylko nowa tabela i nowe kolumny; istniejące dane się nie zmieniają.
create table if not exists public.ksef_xml_runs (
  id uuid primary key default gen_random_uuid(),
  trigger text not null default 'manual',
  status text not null default 'running',
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  hop integer not null default 0,
  total_at_start integer not null default 0,
  downloaded integer not null default 0,
  failed integer not null default 0,
  current_company_id uuid,
  message text,
  companies jsonb not null default '{}'::jsonb
);
create index if not exists ksef_xml_runs_started_idx on public.ksef_xml_runs (started_at desc);
alter table public.ksef_xml_runs enable row level security;

alter table public.ksef_imported_invoices add column if not exists xml_error text;
alter table public.ksef_imported_invoices add column if not exists xml_error_at timestamptz;
alter table public.ksef_imported_invoices add column if not exists xml_attempts smallint not null default 0;
