-- Dziennik wejść superadmina w cudze firmy (lista „Zmień firmę” → tryb superadmina).
-- Dodaje akcję 'superadmin_access' do dozwolonych w company_admin_events.
-- Bez tej zmiany aplikacja działa, tylko wpisy dziennika się nie zapisują.
ALTER TABLE company_admin_events DROP CONSTRAINT IF EXISTS company_admin_events_action_check;
ALTER TABLE company_admin_events
  ADD CONSTRAINT company_admin_events_action_check
  CHECK (action IN ('deleted', 'restored', 'retention_set', 'purged', 'superadmin_access'));
