-- Wycofanie 037: usuwa powiązania odpowiedzi z cytowanymi wiadomościami (same wiadomości zostają).
BEGIN;
DROP INDEX IF EXISTS public.idx_messages_reply_to;
ALTER TABLE public.messages DROP COLUMN IF EXISTS reply_to_id;
COMMIT;
