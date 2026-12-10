-- ROLLBACK 215: usuwa ustawienie widoczności rachunku dla księgowej (aplikacja wraca do pokazywania wszystkich rachunków).
BEGIN;
ALTER TABLE public.company_bank_accounts
  DROP COLUMN IF EXISTS accountant_access;
COMMIT;
