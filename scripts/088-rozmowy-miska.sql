-- 088 (2026-11-27): log wszystkich rozmów z MiSKA (WhatsApp i czat w aplikacji) do testów w panelu superadmina.
-- Identyfikatory jako text: firmy i użytkownicy w tej bazie mają id typu „company-…”, nie uuid.
-- Każde pytanie użytkownika i odpowiedź: kto, firma, kanał, jaką ścieżkę wybrał system (akcja, reguła, wzorzec, model), czas.
-- Tylko serwer (service role) czyta i zapisuje; RLS bez polityk = brak dostępu z przeglądarki.
create table if not exists public.miska_conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  channel text not null check (channel in ('whatsapp', 'app')),
  company_id text,
  company_name text,
  user_id text,
  user_name text,
  phone text,
  question text not null default '',
  answer text,
  route text,
  intent text,
  confidence integer,
  status text not null default 'ok' check (status in ('ok', 'pending', 'error')),
  error text,
  response_ms integer,
  answered_at timestamptz,
  has_media boolean not null default false,
  whatsapp_message_id text,
  invoice_id text
);
create index if not exists miska_conversations_created_idx on public.miska_conversations (created_at desc);
create index if not exists miska_conversations_company_idx on public.miska_conversations (company_id, created_at desc);
alter table public.miska_conversations enable row level security;
