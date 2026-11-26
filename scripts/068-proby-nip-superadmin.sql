-- 068: Dziennik prób użycia NIP-u firmy, która już jest w systemie (widzi je superadmin).
ALTER TABLE company_admin_events DROP CONSTRAINT IF EXISTS company_admin_events_action_check;
ALTER TABLE company_admin_events
  ADD CONSTRAINT company_admin_events_action_check
  CHECK (action IN ('deleted', 'restored', 'retention_set', 'purged', 'superadmin_access', 'nip_attempt'));
