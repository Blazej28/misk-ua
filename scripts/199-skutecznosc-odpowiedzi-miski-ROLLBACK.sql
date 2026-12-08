-- ROLLBACK 199: usuwa rejestr weryfikacji odpowiedzi MiSKI (oceny, korekty i propozycje wiedzy przepadną)
delete from public.miska_knowledge where status in ('proposed','rejected');
drop index if exists public.miska_knowledge_status_idx;
alter table public.miska_knowledge drop constraint if exists miska_knowledge_status_chk;
alter table public.miska_knowledge
  drop column if exists status, drop column if exists anonymized, drop column if exists proposed_by,
  drop column if exists proposed_at, drop column if exists reviewed_by, drop column if exists reviewed_at;
drop table if exists public.ai_answer_reviews;
drop index if exists public.ai_answers_created_idx;
drop index if exists public.ai_answers_company_status_idx;
alter table public.ai_assistant_answers drop constraint if exists ai_answers_verification_status_chk;
alter table public.ai_assistant_answers drop constraint if exists ai_answers_answer_source_chk;
alter table public.ai_assistant_answers drop constraint if exists ai_answers_knowledge_state_chk;
alter table public.ai_assistant_answers
  drop column if exists answer_source, drop column if exists category, drop column if exists verification_status,
  drop column if exists verified_at, drop column if exists verified_by, drop column if exists corrected_answer,
  drop column if exists error_reason, drop column if exists error_note, drop column if exists knowledge_state;
