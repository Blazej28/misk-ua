-- Miękkie usuwanie podmiotów + historia decyzji superadmina.
-- Wyłącznie zmiany addytywne (nowe kolumny i nowa tabela).

ALTER TABLE companies ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS deleted_by text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS deleted_reason text;
-- Do kiedy trzymamy dane po usunięciu (decyzja superadmina, domyślnie +30 dni).
ALTER TABLE companies ADD COLUMN IF NOT EXISTS retain_until timestamptz;
CREATE INDEX IF NOT EXISTS companies_deleted_at_idx ON companies (deleted_at) WHERE deleted_at IS NOT NULL;

-- Poprzednia rola globalna, żeby po odebraniu superadmina wrócić do niej.
ALTER TABLE users ADD COLUMN IF NOT EXISTS role_before_superadmin text;

-- Historia: kto usunął, przywrócił, przedłużył lub trwale skasował podmiot.
-- Bez klucza obcego, żeby wpisy zostały po trwałym usunięciu firmy.
CREATE TABLE IF NOT EXISTS company_admin_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL,
  company_name text,
  company_nip text,
  action text NOT NULL CHECK (action IN ('deleted', 'restored', 'retention_set', 'purged')),
  actor_id text,
  actor_name text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS company_admin_events_company_idx ON company_admin_events (company_id, created_at DESC);
ALTER TABLE company_admin_events ENABLE ROW LEVEL SECURITY;
