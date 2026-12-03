-- 136: KSeF – własne poświadczenia firm i księgowych (MiSK nie jest pośrednikiem w KSeF).
--  kind = 'company_token'  : token KSeF wygenerowany przez firmę na jej NIP (pobieranie i/lub wysyłka)
--  kind = 'accountant_cert': certyfikat KSeF księgowej (osobowy albo biura na NIP), używany do POBIERANIA
--                            faktur jej klientów w MiSK (zgoda: consent_at); wysyłka tylko gdy ona sama klika „Wyślij”.
-- Sekret (token / certyfikat + klucz + hasło) tylko zaszyfrowany (AES-256-GCM, lib/ksef/credentials.ts).
-- Tylko serwer (service role): RLS włączone, bez polityk.
CREATE TABLE IF NOT EXISTS public.ksef_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('company_token', 'accountant_cert')),
  company_id text,
  user_id text,
  user_name text,
  nip text,
  encrypted text NOT NULL,
  can_read boolean NOT NULL DEFAULT false,
  can_write boolean NOT NULL DEFAULT false,
  valid_until timestamptz,
  consent_at timestamptz,
  last_used_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
-- uprawnienia z KSeF (JWT „per”) przy ostatnim sprawdzeniu oraz wyniki per firma (certyfikat księgowej):
-- company_checks = { "<company_id>": { "read": bool, "write": bool, "permissions": [...], "at": "…", "error": "…" } }
ALTER TABLE public.ksef_credentials ADD COLUMN IF NOT EXISTS permissions text[];
ALTER TABLE public.ksef_credentials ADD COLUMN IF NOT EXISTS company_checks jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS ksef_credentials_company_idx ON public.ksef_credentials (company_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS ksef_credentials_user_idx ON public.ksef_credentials (user_id) WHERE revoked_at IS NULL;
ALTER TABLE public.ksef_credentials ENABLE ROW LEVEL SECURITY;
