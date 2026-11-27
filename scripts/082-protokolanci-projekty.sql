-- 082: Protokolanci a projekty firmy.
-- Firma przypisuje protokolantowi projekty (budowy), do których może sporządzać protokoły.
-- Protokolant widzi tylko przypisane projekty (nazwa, zleceniodawca, umowa) i może poprosić o dostęp do innego.
-- Zmiany wyłącznie addytywne. Cofnięcie: 082-protokolanci-projekty-ROLLBACK.sql

alter table public.site_protocols add column if not exists project_id uuid references public.projects(id) on delete set null;
create index if not exists site_protocols_project_idx on public.site_protocols (project_id) where project_id is not null;

create table if not exists public.protocol_writer_projects (
  writer_id uuid not null references public.protocol_writers(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  company_id text not null references public.companies(id) on delete cascade,
  created_by text,
  created_at timestamptz not null default now(),
  primary key (writer_id, project_id)
);
create index if not exists protocol_writer_projects_company_idx on public.protocol_writer_projects (company_id);

create table if not exists public.protocol_project_requests (
  id uuid primary key default gen_random_uuid(),
  company_id text not null references public.companies(id) on delete cascade,
  writer_id uuid not null references public.protocol_writers(id) on delete cascade,
  project_name text not null,
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  project_id uuid references public.projects(id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by text
);
create index if not exists protocol_project_requests_company_idx on public.protocol_project_requests (company_id, status);
create index if not exists protocol_project_requests_writer_idx on public.protocol_project_requests (writer_id);

-- Dostęp wyłącznie przez API (klucz serwisowy) po sprawdzeniu uprawnień
alter table public.protocol_writer_projects enable row level security;
alter table public.protocol_project_requests enable row level security;
revoke all on public.protocol_writer_projects from anon, authenticated;
revoke all on public.protocol_project_requests from anon, authenticated;
