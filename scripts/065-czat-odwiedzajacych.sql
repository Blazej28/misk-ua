-- 065: Czat MiSKA dla odwiedzających (strona logowania, strona główna, rejestracja)
--   visitor_chat_messages – każde pytanie niezalogowanego gościa: odpowiedź, źródła, czy MiSKA znała odpowiedź,
--                           skrót IP (do limitu zapytań, bez zapisywania samego adresu)
--   visitor_leads         – kontakty zostawione w czacie (telefon lub e-mail), status obsługi
-- Gość nie ma dostępu do żadnych danych klientów: tabele czyta i zapisuje tylko serwer (service_role).
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 065-czat-odwiedzajacych-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.visitor_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id text NOT NULL,
  ip_hash text NOT NULL,
  page text,
  question text NOT NULL,
  question_norm text NOT NULL DEFAULT '',
  answer text,
  sources text[] NOT NULL DEFAULT '{}',
  answered boolean NOT NULL DEFAULT false,
  error text,
  model text,
  input_tokens int,
  output_tokens int,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_visitor_chat_ip_time ON public.visitor_chat_messages(ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_chat_time ON public.visitor_chat_messages(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_chat_session ON public.visitor_chat_messages(session_id, created_at);

CREATE TABLE IF NOT EXISTS public.visitor_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id text,
  ip_hash text NOT NULL,
  name text,
  email text,
  phone text,
  message text,
  page text,
  after_hours boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'closed')),
  note text,
  notified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR phone IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_visitor_leads_time ON public.visitor_leads(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_leads_ip_time ON public.visitor_leads(ip_hash, created_at DESC);

ALTER TABLE public.visitor_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.visitor_chat_messages, public.visitor_leads FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on visitor_chat_messages" ON public.visitor_chat_messages;
CREATE POLICY "Service role full access on visitor_chat_messages" ON public.visitor_chat_messages FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on visitor_leads" ON public.visitor_leads;
CREATE POLICY "Service role full access on visitor_leads" ON public.visitor_leads FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
