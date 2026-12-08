-- 202: Skuteczność odpowiedzi MiSKI (zadanie 22)
-- Rejestr odpowiedzi AI z weryfikacją księgowych, historia korekt i propozycje do bazy wiedzy.
-- Bezpieczne do ponownego uruchomienia. Cofnięcie: 202-skutecznosc-odpowiedzi-miski-ROLLBACK.sql

-- 1. Odpowiedź MiSKI: źródło (kod/model), kategoria pytania, status weryfikacji, korekta i przyczyna błędu
alter table public.ai_assistant_answers
  add column if not exists answer_source text,
  add column if not exists category text,
  add column if not exists verification_status text not null default 'pending',
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by text,
  add column if not exists corrected_answer text,
  add column if not exists error_reason text,
  add column if not exists error_note text,
  add column if not exists knowledge_state text;

do $$ begin
  alter table public.ai_assistant_answers add constraint ai_answers_verification_status_chk
    check (verification_status in ('pending','correct','partial','incorrect','forwarded'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.ai_assistant_answers add constraint ai_answers_answer_source_chk
    check (answer_source is null or answer_source in ('code','model'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.ai_assistant_answers add constraint ai_answers_knowledge_state_chk
    check (knowledge_state is null or knowledge_state in ('proposed','published','rejected'));
exception when duplicate_object then null; end $$;

-- Wcześniejsze odpowiedzi: przekazane księgowej/administracji = „Przekazana do księgowej”, reszta czeka na weryfikację
update public.ai_assistant_answers
   set verification_status = 'forwarded'
 where verification_status = 'pending' and (forwarded_at is not null or escalated_at is not null);
update public.ai_assistant_answers
   set answer_source = 'model'
 where answer_source is null and answer is not null;

create index if not exists ai_answers_created_idx on public.ai_assistant_answers (created_at desc);
create index if not exists ai_answers_company_status_idx on public.ai_assistant_answers (company_id, verification_status, created_at desc);

-- 2. Historia weryfikacji i korekt (każda zmiana statusu przez księgową/superadmina)
create table if not exists public.ai_answer_reviews (
  id uuid primary key default gen_random_uuid(),
  answer_id uuid not null references public.ai_assistant_answers(id) on delete cascade,
  company_id text,
  category text,
  reviewer_id text,
  reviewer_name text,
  previous_status text,
  status text not null check (status in ('correct','partial','incorrect')),
  corrected_answer text,
  error_reason text,
  error_note text,
  sent_to_client boolean not null default false,
  proposed_knowledge boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists ai_answer_reviews_answer_idx on public.ai_answer_reviews (answer_id);
create index if not exists ai_answer_reviews_created_idx on public.ai_answer_reviews (created_at desc);
create index if not exists ai_answer_reviews_company_idx on public.ai_answer_reviews (company_id, created_at desc);
alter table public.ai_answer_reviews enable row level security;
revoke all on public.ai_answer_reviews from anon, authenticated;

-- 3. Baza wiedzy MiSKI: propozycje z korekt czekają na superadmina (anonimizacja i zakres) – nie trafiają do MiSKI same
alter table public.miska_knowledge
  add column if not exists status text not null default 'published',
  add column if not exists anonymized boolean not null default false,
  add column if not exists proposed_by text,
  add column if not exists proposed_at timestamptz,
  add column if not exists reviewed_by text,
  add column if not exists reviewed_at timestamptz;
do $$ begin
  alter table public.miska_knowledge add constraint miska_knowledge_status_chk
    check (status in ('published','proposed','rejected'));
exception when duplicate_object then null; end $$;
create index if not exists miska_knowledge_status_idx on public.miska_knowledge (status, created_at desc);
