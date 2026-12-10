-- ROLLBACK 233: usuwa skrzynki pocztowe (połączenia i zaszyfrowane hasła; poczta na serwerach zostaje bez zmian)
DROP TABLE IF EXISTS public.mail_accounts;
