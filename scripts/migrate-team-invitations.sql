-- Zaproszenia do firmy, prośby o dołączenie i szczegółowe uprawnienia.
-- Wyłącznie zmiany addytywne.

-- Szczegółowe uprawnienia członka firmy (NULL = domyślne dla roli)
ALTER TABLE company_users ADD COLUMN IF NOT EXISTS permissions text[];

CREATE TABLE IF NOT EXISTS company_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  -- invite: właściciel/admin zaprasza osobę; request: osoba prosi o dostęp
  kind text NOT NULL CHECK (kind IN ('invite', 'request')),
  email text,
  user_id text REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'viewer' CHECK (role IN ('company_admin', 'accountant', 'invoicer', 'viewer')),
  permissions text[] NOT NULL DEFAULT '{}',
  message text,
  token text UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'revoked')),
  created_by text,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz
);
CREATE INDEX IF NOT EXISTS company_invitations_company_idx ON company_invitations (company_id, status);
CREATE INDEX IF NOT EXISTS company_invitations_email_idx ON company_invitations (lower(email)) WHERE status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS company_invitations_one_pending_request
  ON company_invitations (company_id, user_id) WHERE kind = 'request' AND status = 'pending';
ALTER TABLE company_invitations ENABLE ROW LEVEL SECURITY;
