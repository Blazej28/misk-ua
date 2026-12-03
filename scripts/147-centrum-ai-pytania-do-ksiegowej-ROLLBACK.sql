-- Cofnięcie 147 (kolumny z nowymi danymi znikają; rozmowy i przypisania wracają z kopii)
drop index if exists public.whatsapp_messages_no_conv_idx;
drop index if exists public.ai_assistant_answers_phone_idx;
drop index if exists public.ai_assistant_answers_forwarded_idx;
alter table public.ai_assistant_answers
  drop column if exists rating_source, drop column if exists ai_notice, drop column if exists accountant_delivery,
  drop column if exists proposal_verdict, drop column if exists accountant_replied_by, drop column if exists accountant_replied_at,
  drop column if exists accountant_reply, drop column if exists forwarded_at, drop column if exists proposal, drop column if exists topic;
alter table public.whatsapp_messages drop column if exists topic;
alter table public.conversations drop constraint if exists conversations_phone_company_key;
insert into public.conversations select * from public.conversations_duble_kopia on conflict (id) do nothing;
update public.whatsapp_messages m set conversation_id = k.conversation_id
  from public.whatsapp_messages_rozmowy_kopia k where k.id = m.id;
drop table if exists public.whatsapp_messages_rozmowy_kopia;
drop table if exists public.conversations_duble_kopia;
