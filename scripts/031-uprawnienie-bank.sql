-- Osobne uprawnienie „Rachunki bankowe i wyciągi” (bank), wydzielone z „Podatki, rozliczenia i bank” (finance).
-- Żeby nikt nie stracił dostępu przy wdrożeniu: każdy, kto miał zapisane 'finance', dostaje też 'bank'.
-- Wiersze z permissions = NULL korzystają z domyślnych uprawnień roli (tam 'bank' już jest).
UPDATE company_users
   SET permissions = array_append(permissions, 'bank')
 WHERE permissions IS NOT NULL
   AND 'finance' = ANY(permissions)
   AND NOT ('bank' = ANY(permissions));

UPDATE company_invitations
   SET permissions = array_append(permissions, 'bank')
 WHERE 'finance' = ANY(permissions)
   AND NOT ('bank' = ANY(permissions));
