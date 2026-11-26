-- 063: akceptacja polityki prywatności (RODO) przez użytkowników.
-- Jeden wiersz na każdą akceptację danej wersji polityki (historia zostaje, nic nie nadpisujemy).
-- Dostęp tylko z serwera (service_role); RLS włączone bez polityk = zamknięte dla kluczy publicznych.
-- Wycofanie: 063-zgody-prywatnosc-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS privacy_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  policy_version text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  ip text,
  user_agent text,
  UNIQUE (user_id, policy_version)
);
CREATE INDEX IF NOT EXISTS privacy_consents_user_idx ON privacy_consents(user_id);
ALTER TABLE privacy_consents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON privacy_consents FROM anon, authenticated;
