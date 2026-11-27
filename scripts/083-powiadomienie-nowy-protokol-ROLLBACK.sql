-- Cofnięcie 083: usuwa powiadomienia o protokołach i przywraca poprzednią listę typów.
delete from public.client_notifications where type = 'site_protocol_submitted';
alter table public.client_notifications drop constraint if exists client_notifications_type_check;
alter table public.client_notifications add constraint client_notifications_type_check check (type = any (array[
  'missing_documents', 'document_received', 'reminder', 'system', 'retention_reminder', 'bank_uncovered', 'tax_due',
  'tax_missing_info', 'policy_reminder', 'payment_due', 'contract_reminder', 'medical_reminder'
]::text[]));
