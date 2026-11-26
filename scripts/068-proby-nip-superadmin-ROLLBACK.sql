-- Wycofanie 068 (usuwa wpisy prób NIP, bo stare ograniczenie ich nie dopuszcza)
DELETE FROM company_admin_events WHERE action = 'nip_attempt';
ALTER TABLE company_admin_events DROP CONSTRAINT IF EXISTS company_admin_events_action_check;
ALTER TABLE company_admin_events
  ADD CONSTRAINT company_admin_events_action_check
  CHECK (action IN ('deleted', 'restored', 'retention_set', 'purged', 'superadmin_access'));
