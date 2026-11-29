-- Cofnięcie 095: usuwa kolumny pytań do administracji. Pytania, odpowiedzi MiSKI i oceny zostają.
BEGIN;
DROP INDEX IF EXISTS public.idx_ai_answers_escalated_open;
ALTER TABLE public.ai_assistant_answers DROP CONSTRAINT IF EXISTS ai_assistant_answers_admin_reply_check;
ALTER TABLE public.ai_assistant_answers
  DROP COLUMN IF EXISTS reply_delivery,
  DROP COLUMN IF EXISTS admin_replied_by,
  DROP COLUMN IF EXISTS admin_replied_at,
  DROP COLUMN IF EXISTS admin_reply,
  DROP COLUMN IF EXISTS escalated_at,
  DROP COLUMN IF EXISTS phone,
  DROP COLUMN IF EXISTS channel;
COMMIT;
