-- UA · baza misk-ua · ROLLBACK migracji 175 (MISK-006 ankieta wartości produktu)
-- Usuwa licznik czasu, odpowiedzi z ankiety i grupy AI.
begin;
drop function if exists public.value_survey_add_seconds(text, text, text, integer);
drop table if exists public.value_survey_ai_groups;
drop table if exists public.value_survey;
commit;
