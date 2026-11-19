-- ============================================================
-- 005: Ujednolicenie ograniczeń CHECK w ksef_integrations
-- Scalone z: ksef-handoff (fix-ksef-db.sql) + ksef-handoff2 (HANDOFF.md, stan bazy)
-- Wartości zgodne z tym, co zapisuje aktualny kod (kod/app/api/integrations/ksef/route.ts,
-- sync-invoices/route.ts). Uruchom w Supabase -> SQL Editor DOPIERO po sprawdzeniu,
-- czy obecne constrainty w bazie nie są już takie same (patrz zapytanie na końcu).
-- ============================================================

BEGIN;

-- 1. connection_status (zestaw z handoff2 = zestaw z fix-ksef-db.sql)
UPDATE ksef_integrations
SET connection_status = 'not_connected'
WHERE connection_status IS NULL OR connection_status NOT IN (
  'not_connected','not_configured','waiting_for_permissions','backend_not_configured',
  'connected','permissions_granted','auth_error','no_permission','sync_error',
  'disconnected','test_mode'
);

ALTER TABLE ksef_integrations
  DROP CONSTRAINT IF EXISTS ksef_integrations_connection_status_check;
ALTER TABLE ksef_integrations
  ADD CONSTRAINT ksef_integrations_connection_status_check
  CHECK (connection_status IN (
    'not_connected','not_configured','waiting_for_permissions','backend_not_configured',
    'connected','permissions_granted','auth_error','no_permission','sync_error',
    'disconnected','test_mode'
  ));

-- 2. certificate_status: polskie wartości (stara migracja miała angielskie)
ALTER TABLE ksef_integrations ADD COLUMN IF NOT EXISTS certificate_status text;
ALTER TABLE ksef_integrations
  DROP CONSTRAINT IF EXISTS ksef_integrations_certificate_status_check;

UPDATE ksef_integrations SET certificate_status = CASE certificate_status
  WHEN 'active'       THEN 'aktywny'
  WHEN 'expired'      THEN 'wygasły'
  WHEN 'error'        THEN 'błąd'
  WHEN 'not_provided' THEN 'brak'
  ELSE certificate_status END;
UPDATE ksef_integrations SET certificate_status = 'brak'
WHERE certificate_status IS NULL OR certificate_status NOT IN
  ('brak','wnioskowany','aktywny','wygasły','unieważniony','błąd');

ALTER TABLE ksef_integrations ALTER COLUMN certificate_status SET DEFAULT 'brak';
ALTER TABLE ksef_integrations
  ADD CONSTRAINT ksef_integrations_certificate_status_check
  CHECK (certificate_status IN ('brak','wnioskowany','aktywny','wygasły','unieważniony','błąd'));

-- 3. Kolumny używane przez kod (bezpieczne, IF NOT EXISTS)
ALTER TABLE ksef_integrations ADD COLUMN IF NOT EXISTS access_token text;
ALTER TABLE ksef_integrations ADD COLUMN IF NOT EXISTS refresh_token text;
ALTER TABLE ksef_integrations ADD COLUMN IF NOT EXISTS token_valid_until timestamptz;
ALTER TABLE ksef_integrations ADD COLUMN IF NOT EXISTS last_sync_at timestamptz;
ALTER TABLE ksef_integrations ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE ksef_integrations ADD COLUMN IF NOT EXISTS environment text DEFAULT 'production';
UPDATE ksef_integrations SET environment = 'production' WHERE environment IS NULL;

COMMIT;

-- Podgląd constraintów po zmianie:
SELECT conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid = 'public.ksef_integrations'::regclass AND contype = 'c';
