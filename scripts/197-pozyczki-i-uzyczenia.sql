-- 197-pozyczki-i-uzyczenia.sql
-- Pożyczki i użyczenia (port PL 200): rejestr company_financing, pliki umów company_financing_files,
-- przypięcie operacji z wyciągu bank_transactions.financing_id. companies.id w tej bazie = text.
-- Tabele tylko dla serwera (RLS włączone, bez polityk – dostęp przez service_role). ROLLBACK: 197-pozyczki-i-uzyczenia-ROLLBACK.sql
begin;

create table if not exists public.company_financing (
  id uuid primary key default gen_random_uuid(),
  company_id text not null references public.companies(id) on delete cascade,
  kind text not null default 'loan' check (kind in ('loan', 'lending', 'own_contribution', 'capital_contribution', 'other')),
  lender_type text not null default 'company' check (lender_type in ('company', 'shareholder', 'owner', 'person', 'other')),
  lender_name text not null,
  lender_nip text,
  match_hint text,
  agreed_amount numeric,
  interest_rate numeric,
  start_date date,
  repay_date date,
  notes text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists company_financing_company_idx on public.company_financing (company_id) where deleted_at is null;

create table if not exists public.company_financing_files (
  id uuid primary key default gen_random_uuid(),
  financing_id uuid not null references public.company_financing(id) on delete cascade,
  company_id text not null references public.companies(id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists company_financing_files_fin_idx on public.company_financing_files (financing_id);

alter table public.bank_transactions add column if not exists financing_id uuid references public.company_financing(id) on delete set null;
create index if not exists bank_transactions_financing_idx on public.bank_transactions (financing_id) where financing_id is not null;

alter table public.company_financing enable row level security;
alter table public.company_financing_files enable row level security;

commit;
