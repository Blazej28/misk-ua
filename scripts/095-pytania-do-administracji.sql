-- 095: pytania, na które MiSKA nie znała odpowiedzi, trafiają do administracji (panel superadmina).
-- Superadmin odpowiada, a odpowiedź wraca do użytkownika (powiadomienie w aplikacji, e-mail, WhatsApp).
BEGIN;
ALTER TABLE public.ai_assistant_answers
  ADD COLUMN IF NOT EXISTS channel text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS escalated_at timestamptz,
  ADD COLUMN IF NOT EXISTS admin_reply text,
  ADD COLUMN IF NOT EXISTS admin_replied_at timestamptz,
  ADD COLUMN IF NOT EXISTS admin_replied_by text,
  ADD COLUMN IF NOT EXISTS reply_delivery jsonb;
ALTER TABLE public.ai_assistant_answers
  ADD CONSTRAINT ai_assistant_answers_admin_reply_check CHECK (admin_reply IS NULL OR char_length(admin_reply) <= 4000);
CREATE INDEX IF NOT EXISTS idx_ai_answers_escalated_open
  ON public.ai_assistant_answers (escalated_at DESC)
  WHERE escalated_at IS NOT NULL AND admin_replied_at IS NULL AND reviewed_at IS NULL;
COMMIT;
