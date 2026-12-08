-- ROLLBACK 203: usuwa statusy spraw z Wiadomości. Rozmowy i wiadomości zostają (tylko bez statusu i rodzaju autora).
DROP INDEX IF EXISTS public.idx_message_threads_case;
DROP INDEX IF EXISTS public.idx_message_threads_case_client;
ALTER TABLE public.message_threads DROP CONSTRAINT IF EXISTS message_threads_case_status_check;
ALTER TABLE public.message_threads DROP CONSTRAINT IF EXISTS message_threads_case_channel_check;
ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_author_kind_check;
ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_channel_check;
ALTER TABLE public.message_threads
  DROP COLUMN IF EXISTS case_status, DROP COLUMN IF EXISTS case_channel, DROP COLUMN IF EXISTS client_user_id,
  DROP COLUMN IF EXISTS assigned_to, DROP COLUMN IF EXISTS taken_over_by, DROP COLUMN IF EXISTS taken_over_at,
  DROP COLUMN IF EXISTS waiting_since, DROP COLUMN IF EXISTS first_response_at, DROP COLUMN IF EXISTS reminded_at,
  DROP COLUMN IF EXISTS status_changed_at, DROP COLUMN IF EXISTS closed_at;
ALTER TABLE public.messages
  DROP COLUMN IF EXISTS author_kind, DROP COLUMN IF EXISTS channel, DROP COLUMN IF EXISTS internal,
  DROP COLUMN IF EXISTS delivery, DROP COLUMN IF EXISTS ai_answer_id;
