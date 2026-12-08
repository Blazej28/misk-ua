-- 200: Sprawy w Wiadomościach – dwustronna komunikacja klienta z księgową (WhatsApp i panel).
--   message_threads: status sprawy (nowa / oczekująca na księgową / w trakcie / odpowiedziana / zamknięta),
--     kanał (whatsapp / app), klient, przypisana księgowa, przejęcie rozmowy przez księgową (MiSKA wtedy nie
--     odpowiada), od kiedy klient czeka, pierwsza odpowiedź, przypomnienie o nieobsłużonej sprawie, zamknięcie.
--   messages: kto pisze (klient / MiSKA AI / księgowa / system), kanał, notatka wewnętrzna (widzi tylko księgowa),
--     dostarczenie na WhatsApp (wysłano / w kolejce – poza oknem 24 h / błąd), powiązanie z pytaniem w Centrum AI.
-- Tylko ADD COLUMN IF NOT EXISTS i CREATE INDEX IF NOT EXISTS – nic nie jest kasowane. Można uruchomić wielokrotnie.
-- Kod działa też bez tej migracji (bez statusów spraw). Wycofanie: 200-sprawy-rozmow-klient-ksiegowa-ROLLBACK.sql
DO $$
DECLARE user_type text;
BEGIN
  SELECT data_type INTO user_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';
  EXECUTE format($f$
    ALTER TABLE public.message_threads
      ADD COLUMN IF NOT EXISTS case_status text,
      ADD COLUMN IF NOT EXISTS case_channel text,
      ADD COLUMN IF NOT EXISTS client_user_id %1$s REFERENCES public.users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS assigned_to %1$s REFERENCES public.users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS taken_over_by %1$s REFERENCES public.users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS taken_over_at timestamptz,
      ADD COLUMN IF NOT EXISTS waiting_since timestamptz,
      ADD COLUMN IF NOT EXISTS first_response_at timestamptz,
      ADD COLUMN IF NOT EXISTS reminded_at timestamptz,
      ADD COLUMN IF NOT EXISTS status_changed_at timestamptz,
      ADD COLUMN IF NOT EXISTS closed_at timestamptz
  $f$, user_type);
END $$;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS author_kind text,
  ADD COLUMN IF NOT EXISTS channel text,
  ADD COLUMN IF NOT EXISTS internal boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS delivery text,
  ADD COLUMN IF NOT EXISTS ai_answer_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'message_threads_case_status_check') THEN
    ALTER TABLE public.message_threads ADD CONSTRAINT message_threads_case_status_check
      CHECK (case_status IS NULL OR case_status IN ('new','waiting_accountant','in_progress','answered','closed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'message_threads_case_channel_check') THEN
    ALTER TABLE public.message_threads ADD CONSTRAINT message_threads_case_channel_check
      CHECK (case_channel IS NULL OR case_channel IN ('whatsapp','app'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'messages_author_kind_check') THEN
    ALTER TABLE public.messages ADD CONSTRAINT messages_author_kind_check
      CHECK (author_kind IS NULL OR author_kind IN ('client','ai','accountant','system'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'messages_channel_check') THEN
    ALTER TABLE public.messages ADD CONSTRAINT messages_channel_check
      CHECK (channel IS NULL OR channel IN ('whatsapp','app'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_message_threads_case
  ON public.message_threads (company_id, case_status, waiting_since) WHERE case_status IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_message_threads_case_client
  ON public.message_threads (client_user_id, company_id) WHERE case_status IS NOT NULL;

-- Istniejące rozmowy z MiSKI (tematy poniżej) stają się sprawami: klient = autor rozmowy; kanał WhatsApp tylko dla „WhatsApp: …”.
-- Odpowiedziana, gdy ostatnią wiadomość napisał ktoś inny; bez odpowiedzi od ponad 14 dni – zamknięta; inaczej oczekująca.
-- reminded_at = teraz: po wdrożeniu nie wysyłamy naraz przypomnień o starych sprawach (kolejne – po 24 h).
WITH last AS (
  SELECT t.id,
         (SELECT m.sender_id FROM public.messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1) AS last_sender
    FROM public.message_threads t
)
UPDATE public.message_threads t
   SET case_channel = CASE WHEN t.subject LIKE 'WhatsApp:%' THEN 'whatsapp' ELSE 'app' END,
       client_user_id = t.created_by,
       case_status = CASE WHEN l.last_sender IS DISTINCT FROM t.created_by THEN 'answered'
                          WHEN t.last_message_at < now() - interval '14 days' THEN 'closed'
                          ELSE 'waiting_accountant' END,
       waiting_since = CASE WHEN l.last_sender IS DISTINCT FROM t.created_by OR t.last_message_at < now() - interval '14 days' THEN NULL
                            ELSE t.last_message_at END,
       closed_at = CASE WHEN l.last_sender IS NOT DISTINCT FROM t.created_by AND t.last_message_at < now() - interval '14 days' THEN now() END,
       reminded_at = now(),
       status_changed_at = now()
  FROM last l
 WHERE l.id = t.id AND t.case_status IS NULL
   AND (t.subject LIKE 'WhatsApp:%' OR t.subject LIKE 'MiSKA:%' OR t.subject LIKE 'Wiadomości głosowe:%' OR t.subject LIKE 'Голосові повідомлення:%');
