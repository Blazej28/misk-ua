-- 021: Wiadomości między użytkownikami firmy (z plikami i podpisem) oraz licznik użycia SI MSK
--
-- Zasady (jak w 020):
--  * tylko CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS: nic istniejącego nie jest zmieniane,
--  * company_id TEXT → companies(id), user_id TEXT → users(id),
--  * RLS włączone bez polityk + brak praw dla anon/authenticated: czyta i pisze tylko API (service_role),
--    które sprawdza firmę ORAZ to, czy osoba jest uczestnikiem rozmowy.
-- Wycofanie: scripts/021-wiadomosci-si-msk-ROLLBACK.sql

BEGIN;

-- ==================== ROZMOWY ====================
CREATE TABLE IF NOT EXISTS public.message_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  subject TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
  created_by TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_message_threads_company ON public.message_threads(company_id, last_message_at DESC);

-- Uczestnicy rozmowy: tylko oni widzą wiadomości i pliki (nie cała firma)
CREATE TABLE IF NOT EXISTS public.message_thread_members (
  thread_id UUID NOT NULL REFERENCES public.message_threads(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  last_read_at TIMESTAMPTZ,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_message_thread_members_user ON public.message_thread_members(user_id);

CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.message_threads(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  sender_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  body TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 10000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON public.messages(thread_id, created_at);

-- Pliki w prywatnym Vercel Blob: messages/<companyId>/<threadId>/<plik>
CREATE TABLE IF NOT EXISTS public.message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  thread_id UUID NOT NULL REFERENCES public.message_threads(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  uploaded_by TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  mime_type TEXT,
  file_size BIGINT,
  needs_signature BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_message_attachments_thread ON public.message_attachments(thread_id);
CREATE INDEX IF NOT EXISTS idx_message_attachments_path ON public.message_attachments(file_path);

-- Podpis / akceptacja dokumentu przez uczestnika (po jednym wpisie na osobę)
CREATE TABLE IF NOT EXISTS public.message_signatures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attachment_id UUID NOT NULL REFERENCES public.message_attachments(id) ON DELETE CASCADE,
  thread_id UUID NOT NULL REFERENCES public.message_threads(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('signed','rejected')),
  note TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
  signed_file_name TEXT,
  signed_file_path TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (attachment_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_message_signatures_path ON public.message_signatures(signed_file_path);

-- ==================== SI MSK ====================
-- Jeden wiersz na pytanie: limity dzienne na osobę i firmę oraz koszt (tokeny). Bez treści rozmów.
CREATE TABLE IF NOT EXISTS public.ai_assistant_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role TEXT,
  model TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_assistant_usage_user ON public.ai_assistant_usage(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_assistant_usage_company ON public.ai_assistant_usage(company_id, created_at DESC);

-- ==================== DOSTĘP ====================
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['message_threads','message_thread_members','messages','message_attachments',
    'message_signatures','ai_assistant_usage']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

COMMIT;
