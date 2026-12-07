-- UA · baza misk-ua · migracja 175 · wiadomości głosowe (WhatsApp i panel) – uruchomić po wgraniu schematu aplikacji
-- Nagrania głosowe: wiersz w voice_messages (transkrypcja, rozpoznane polecenie, dane do potwierdzenia,
-- przekazanie księgowej) i plik w PRYWATNYM magazynie „voice-messages”.
-- Zasady: dostęp tylko przez serwer (RLS bez polityk, brak praw anon/authenticated), odsłuch przez
-- /api/voice/messages/<id>/audio z kontrolą dostępu, plik usuwany po 90 dniach (expires_at, cron dzienny).
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 175-wiadomosci-glosowe-ROLLBACK.sql
BEGIN;

-- Typy id firm i osób jak w bazie (w PL: text)
DO $$
DECLARE company_type text; user_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO company_type FROM pg_attribute a
  WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  SELECT format_type(a.atttypid, a.atttypmod) INTO user_type FROM pg_attribute a
  WHERE a.attrelid = 'public.users'::regclass AND a.attname = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.voice_messages (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %1$s REFERENCES public.companies(id) ON DELETE CASCADE,
      user_id %2$s,
      source text NOT NULL CHECK (source IN ('whatsapp', 'panel')),
      phone text,
      whatsapp_message_id uuid,
      storage_path text,
      mime_type text NOT NULL DEFAULT 'audio/ogg',
      bytes integer NOT NULL DEFAULT 0,
      language text NOT NULL DEFAULT 'uk',
      transcript text,
      status text NOT NULL DEFAULT 'transcribed'
        CHECK (status IN ('transcribed', 'failed', 'awaiting_confirmation', 'confirmed', 'cancelled')),
      intent text,
      findings jsonb NOT NULL DEFAULT '[]'::jsonb,
      candidate_company_ids %1$s[],
      forwarded_at timestamptz,
      forwarded_by %2$s,
      forwarded_thread_id uuid,
      expires_at timestamptz NOT NULL DEFAULT now() + interval '90 days',
      audio_deleted_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, company_type, coalesce(user_type, 'text'));
END $$;

COMMENT ON TABLE public.voice_messages IS 'Wiadomości głosowe (WhatsApp i panel): transkrypcja, polecenie, potwierdzenie, przekazanie księgowej. Plik w prywatnym magazynie voice-messages, usuwany po expires_at.';

CREATE INDEX IF NOT EXISTS voice_messages_company_created_idx ON public.voice_messages (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS voice_messages_user_created_idx ON public.voice_messages (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS voice_messages_phone_created_idx ON public.voice_messages (phone, created_at DESC);
CREATE INDEX IF NOT EXISTS voice_messages_expires_idx ON public.voice_messages (expires_at) WHERE storage_path IS NOT NULL;

ALTER TABLE public.voice_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.voice_messages FROM anon, authenticated;

-- Prywatny magazyn nagrań (bez publicznych adresów), limit pliku 16 MB
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('voice-messages', 'voice-messages', false, 16777216)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 16777216;

COMMIT;
