-- 233 (2026-12-10): Poczta – firmowe skrzynki e-mail osoby w MiSK (/poczta)
--   mail_accounts: skrzynka podłączona przez osobę (IMAP/SMTP albo Microsoft 365 przez Graph).
--   Hasło IMAP albo token odświeżania Microsoft tylko zaszyfrowane (secret_sealed, access_sealed; klucz na serwerze).
--   Treści maili nie są zapisywane – aplikacja czyta je na bieżąco z serwera poczty.
--   Dostęp tylko z serwera (RLS bez polityk); każda osoba widzi wyłącznie swoje skrzynki.
-- Można uruchomić wielokrotnie. Wycofanie: 233-poczta-skrzynki-ROLLBACK.sql
DO $$
DECLARE user_type text;
BEGIN
  -- typ users.id (text albo uuid – zależnie od bazy)
  SELECT data_type INTO user_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.mail_accounts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id %1$s NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      email text NOT NULL,
      display_name text,
      label text,
      provider text NOT NULL CHECK (provider IN ('imap', 'microsoft')),
      imap_host text,
      imap_port integer,
      imap_secure boolean,
      smtp_host text,
      smtp_port integer,
      smtp_secure boolean,
      username text,
      secret_sealed text,
      access_sealed text,
      token_expires_at timestamptz,
      signature text,
      last_error text,
      last_used_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, COALESCE(user_type, 'text'));
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS mail_accounts_user_email_uidx ON public.mail_accounts (user_id, lower(email));
CREATE INDEX IF NOT EXISTS idx_mail_accounts_user ON public.mail_accounts (user_id);
ALTER TABLE public.mail_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mail_accounts FROM anon, authenticated;
COMMENT ON TABLE public.mail_accounts IS 'Poczta: skrzynki e-mail osób (IMAP/SMTP, Microsoft 365); sekrety zaszyfrowane, treści maili nie są przechowywane';
