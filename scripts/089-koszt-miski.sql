-- 089 (2026-11-27): koszt MiSKI na firmy.
-- 1) Log rozmów (miska_conversations, migracja 088) zapisuje model i tokeny każdej odpowiedzi AI
--    – widać je w /nimda/rozmowy-miska.
-- 2) Licznik pytań ai_assistant_usage (migracja 021, ma już model i tokeny) dostaje kanał
--    (whatsapp / app), żeby raport /nimda/koszt-miski dzielił pytania na WhatsApp i czat.
-- Tylko nowe, puste kolumny; żadne istniejące dane się nie zmieniają.
alter table public.miska_conversations add column if not exists model text;
alter table public.miska_conversations add column if not exists input_tokens integer;
alter table public.miska_conversations add column if not exists output_tokens integer;

alter table public.ai_assistant_usage add column if not exists channel text;

create index if not exists ai_assistant_usage_created_idx on public.ai_assistant_usage (created_at);
