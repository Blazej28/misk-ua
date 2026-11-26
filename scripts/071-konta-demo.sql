-- 071: Konta demo dla nowych osób (firma budowlana, myjnia i oklejanie aut).
-- Zmiany wyłącznie addytywne. Cofnięcie: 071-konta-demo-ROLLBACK.sql

-- Konto demo (osoba zostawiła dane w formularzu „Wypróbuj demo”)
alter table public.users add column if not exists is_demo boolean not null default false;

-- Firma demo: odizolowana, bez wysyłek na zewnątrz, kasowana po 14 dniach bez użycia
alter table public.companies add column if not exists is_demo boolean not null default false;
alter table public.companies add column if not exists demo_kind text;
alter table public.companies add column if not exists demo_last_used_at timestamptz;
create index if not exists companies_demo_idx on public.companies (demo_last_used_at) where is_demo;

-- Leady z formularza demo (do późniejszego kontaktu)
create table if not exists public.demo_leads (
  id uuid primary key default gen_random_uuid(),
  user_id text references public.users(id) on delete set null,
  name text not null,
  email text not null,
  phone text,
  company_name text,
  demo_kind text not null,
  consent_contact boolean not null default false,
  ip_hash text,
  user_agent text,
  status text not null default 'new',
  note text,
  visits integer not null default 1,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists demo_leads_created_idx on public.demo_leads (created_at desc);
create index if not exists demo_leads_email_idx on public.demo_leads (lower(email));
alter table public.demo_leads enable row level security;

-- Oferta dla auta klienta: numer rejestracyjny, VIN, marka, model, rok, przebieg
alter table public.sales_offers add column if not exists vehicle jsonb;

-- Protokół odbioru auta po zakończeniu prac (ze zdjęciami przed i po)
create table if not exists public.work_protocols (
  id uuid primary key default gen_random_uuid(),
  company_id text not null references public.companies(id) on delete cascade,
  offer_id uuid references public.sales_offers(id) on delete set null,
  number text not null,
  number_seq integer not null,
  number_year integer not null,
  status text not null default 'draft',
  work_date date not null default current_date,
  buyer_name text,
  buyer_phone text,
  buyer_email text,
  vehicle jsonb,
  works jsonb not null default '[]'::jsonb,
  photos jsonb not null default '[]'::jsonb,
  notes text,
  handed_over_to text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, number_year, number_seq)
);
create index if not exists work_protocols_company_idx on public.work_protocols (company_id, work_date desc);
create index if not exists work_protocols_offer_idx on public.work_protocols (offer_id);
alter table public.work_protocols enable row level security;
