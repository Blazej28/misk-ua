-- 147: Centrum AI – koniec podwójnych rozmów, temat wiadomości, pytania przekazane księgowej i nauka MiSKI
-- Cofnięcie: 147-centrum-ai-pytania-do-ksiegowej-ROLLBACK.sql

-- 1. Kopie przed porządkami (do cofnięcia)
create table if not exists public.conversations_duble_kopia as select * from public.conversations where false;
create table if not exists public.whatsapp_messages_rozmowy_kopia (id uuid primary key, conversation_id uuid);
insert into public.whatsapp_messages_rozmowy_kopia (id, conversation_id)
  select id, conversation_id from public.whatsapp_messages where conversation_id is not null
  on conflict (id) do nothing;

-- 2. Firma wiadomości wysłanych z Centrum AI (zapisywały się bez firmy) – z rozmowy
update public.whatsapp_messages m set company_id = c.company_id
  from public.conversations c
  where m.conversation_id = c.id and m.company_id is null and c.company_id is not null;

-- 3. Jedna rozmowa na numer i firmę: zostaje ta z największą liczbą wiadomości, reszta do kopii
with ranked as (
  select c.id, row_number() over (
    partition by c.contact_phone, c.company_id
    order by (select count(*) from public.whatsapp_messages w where w.conversation_id = c.id) desc, c.created_at desc
  ) as rn
  from public.conversations c
)
insert into public.conversations_duble_kopia select c.* from public.conversations c join ranked r on r.id = c.id where r.rn > 1;

update public.whatsapp_messages set conversation_id = null
  where conversation_id in (select id from public.conversations_duble_kopia);
delete from public.conversations where id in (select id from public.conversations_duble_kopia);

alter table public.conversations
  add constraint conversations_phone_company_key unique nulls not distinct (contact_phone, company_id);

-- 4. Rozmowy dla każdej pary numer + firma z historii WhatsApp i przypisanie wiadomości
insert into public.conversations (contact_phone, company_id, contact_name, last_message_at, unread_count, status)
  select phone, company_id, max(user_name), max(created_at), 0, 'active'
  from (
    select case when direction = 'incoming' then from_number else to_number end as phone, company_id, user_name, created_at
    from public.whatsapp_messages
  ) x
  where phone is not null and phone like 'whatsapp:%'
  group by phone, company_id
  on conflict (contact_phone, company_id) do nothing;

update public.whatsapp_messages m set conversation_id = c.id
  from public.conversations c
  where c.contact_phone = case when m.direction = 'incoming' then m.from_number else m.to_number end
    and c.company_id is not distinct from m.company_id
    and m.conversation_id is distinct from c.id;

update public.conversations c set
  last_message_at = s.last_at,
  last_message_preview = left(coalesce(s.body, 'Załącznik'), 100)
  from (
    select distinct on (conversation_id) conversation_id, created_at as last_at, body
    from public.whatsapp_messages where conversation_id is not null
    order by conversation_id, created_at desc
  ) s
  where s.conversation_id = c.id;

-- 5. Temat wiadomości (MiSKA rozpoznaje): ksiegowa | program | inne | nieodpowiednie.
--    Księgowa nie widzi w Centrum AI wiadomości o obsłudze programu, pogaduszek i treści nieprzyzwoitych.
alter table public.whatsapp_messages add column if not exists topic text;

-- 6. Odpowiedzi MiSKI: temat, propozycja dla księgowej, przekazanie i odpowiedź księgowej, ocena propozycji
alter table public.ai_assistant_answers
  add column if not exists topic text,
  add column if not exists proposal text,
  add column if not exists forwarded_at timestamptz,
  add column if not exists accountant_reply text,
  add column if not exists accountant_replied_at timestamptz,
  add column if not exists accountant_replied_by text,
  add column if not exists proposal_verdict text check (proposal_verdict in ('accepted', 'edited', 'rejected')),
  add column if not exists accountant_delivery jsonb,
  add column if not exists ai_notice boolean not null default false,
  add column if not exists rating_source text;

create index if not exists ai_assistant_answers_forwarded_idx on public.ai_assistant_answers (company_id, forwarded_at) where forwarded_at is not null;
create index if not exists ai_assistant_answers_phone_idx on public.ai_assistant_answers (phone, created_at desc) where phone is not null;
create index if not exists whatsapp_messages_no_conv_idx on public.whatsapp_messages (created_at) where conversation_id is null;
