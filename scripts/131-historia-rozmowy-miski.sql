-- 131 (2026-12-02): historia rozmowy z MiSKĄ w aplikacji, trzymana przez 24 godziny dla osoby i firmy.
-- Jeden wiersz na (użytkownik, firma) z listą wiadomości (jsonb, każda z czasem „at”).
-- Wiadomości starsze niż 24 h serwer pomija przy odczycie i usuwa przy zapisie; „Nowa rozmowa” kasuje wiersz.
-- Identyfikatory jako text (firmy mają id typu „company-…”). Tylko serwer (service role); RLS bez polityk.
-- Wycofanie: scripts/131-historia-rozmowy-miski-ROLLBACK.sql
create table if not exists public.miska_chat_history (
  user_id text not null,
  company_id text not null,
  messages jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, company_id)
);
create index if not exists miska_chat_history_updated_idx on public.miska_chat_history (updated_at);
alter table public.miska_chat_history enable row level security;
