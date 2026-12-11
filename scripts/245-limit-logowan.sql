-- 245 (UA, baza misk-ua): limit nieudanych logowań wspólny dla wszystkich serwerów (audyt bezpieczeństwa 10.12.2026).
-- Tabela tylko dla serwera (service_role): skróty e-maila i adresu IP (bez danych wprost), wpisy starsze niż doba są sprzątane.
-- Wycofanie: 245-limit-logowan-ROLLBACK.sql
create table if not exists public.auth_login_failures (
  id bigserial primary key,
  email_hash text not null,
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists auth_login_failures_email_idx on public.auth_login_failures (email_hash, created_at desc);
create index if not exists auth_login_failures_ip_idx on public.auth_login_failures (ip_hash, created_at desc);
alter table public.auth_login_failures enable row level security;
revoke all on public.auth_login_failures from anon, authenticated;
revoke all on sequence public.auth_login_failures_id_seq from anon, authenticated;
