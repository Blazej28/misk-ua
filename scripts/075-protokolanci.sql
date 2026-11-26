-- 075: Protokolanci i protokoły odbioru robót od nich (budowy).
-- Protokolant to osoba z zewnątrz (np. przedstawiciel zleceniodawcy albo kierownik),
-- która w programie firmy sporządza protokoły. NIE jest członkiem firmy (brak wiersza w company_users),
-- więc nie widzi żadnych innych danych firmy. Własną firmę / PIT / demo prowadzi osobno na swoim koncie.
-- Zmiany wyłącznie addytywne. Cofnięcie: 075-protokolanci-ROLLBACK.sql

create table if not exists public.protocol_writers (
  id uuid primary key default gen_random_uuid(),
  company_id text not null references public.companies(id) on delete cascade,
  user_id text references public.users(id) on delete cascade,
  name text not null,
  email text,
  -- Dane podpowiadane w formularzu (np. firma zleceniodawcy, którą reprezentuje)
  defaults jsonb not null default '{}'::jsonb,
  token text unique,
  status text not null default 'invited' check (status in ('invited', 'active', 'revoked')),
  created_by text,
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);
create index if not exists protocol_writers_company_idx on public.protocol_writers (company_id, status);
create index if not exists protocol_writers_user_idx on public.protocol_writers (user_id) where user_id is not null;
create unique index if not exists protocol_writers_one_per_user on public.protocol_writers (company_id, user_id) where user_id is not null and status <> 'revoked';

create table if not exists public.site_protocols (
  id uuid primary key default gen_random_uuid(),
  company_id text not null references public.companies(id) on delete cascade,
  writer_id uuid references public.protocol_writers(id) on delete set null,
  created_by text,
  number text not null,
  number_seq integer not null,
  number_year integer not null,
  -- draft: zapisany przez protokolanta, submitted: wysłany do firmy, approved: zatwierdzony, rejected: do poprawy
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected')),
  protocol_date date not null default current_date,
  site text,
  contract_number text,
  period_from date,
  period_to date,
  client_name text,
  client_nip text,
  client_address text,
  client_representative text,
  contractor_name text,
  contractor_nip text,
  contractor_representative text,
  items jsonb not null default '[]'::jsonb,
  net_total numeric(14,2) not null default 0,
  notes text,
  signed_file jsonb,
  reject_reason text,
  submitted_at timestamptz,
  approved_at timestamptz,
  approved_by text,
  invoice_id uuid references public.sales_invoices(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, number_year, number_seq)
);
create index if not exists site_protocols_company_idx on public.site_protocols (company_id, protocol_date desc);
create index if not exists site_protocols_writer_idx on public.site_protocols (writer_id);
create index if not exists site_protocols_invoice_idx on public.site_protocols (invoice_id) where invoice_id is not null;

-- RLS: program nie używa Supabase Auth, dane czyta tylko serwer (klucz serwisowy) po sprawdzeniu,
-- czy to właściciel/fakturzysta firmy albo protokolant tego protokołu. Klucz publiczny (anon/authenticated)
-- nie ma do tych tabel żadnego dostępu.
alter table public.protocol_writers enable row level security;
alter table public.site_protocols enable row level security;
revoke all on public.protocol_writers from anon, authenticated;
revoke all on public.site_protocols from anon, authenticated;
