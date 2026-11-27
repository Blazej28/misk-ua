-- Cofnięcie 089: usuwa kolumny model/tokenów z logu rozmów i kanał z licznika pytań MiSKI.
-- Licznik pytań i tokeny w ai_assistant_usage zostają (były tam przed 089).
drop index if exists public.ai_assistant_usage_created_idx;
alter table public.ai_assistant_usage drop column if exists channel;
alter table public.miska_conversations drop column if exists output_tokens;
alter table public.miska_conversations drop column if exists input_tokens;
alter table public.miska_conversations drop column if exists model;
