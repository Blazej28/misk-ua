-- 037: Odpowiedź z cytatem w Wiadomościach (jak w WhatsAppie)
-- messages.reply_to_id → cytowana wiadomość z tej samej rozmowy (sprawdza API).
-- Usunięcie cytowanej wiadomości nie usuwa odpowiedzi (ON DELETE SET NULL).
-- Tylko ADD COLUMN IF NOT EXISTS i CREATE INDEX IF NOT EXISTS. Wycofanie: 037-wiadomosci-cytaty-ROLLBACK.sql
BEGIN;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS reply_to_id UUID REFERENCES public.messages(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_messages_reply_to ON public.messages(reply_to_id) WHERE reply_to_id IS NOT NULL;
COMMIT;
