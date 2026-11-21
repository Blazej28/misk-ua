-- Wycofanie 025: usuwa oznaczenia przelewów własnych i rodzaje rachunków.
-- Rachunki dodane z wyciągów i wykryte automatycznie (source <> 'manual') są usuwane, a operacje i wyciągi
-- tracą przypięcie do nich (bank_account_id = NULL, jak przed 025). Operacje z wyciągów zostają bez zmian.
BEGIN;
UPDATE public.bank_transactions t SET bank_account_id = NULL
FROM public.company_bank_accounts a WHERE t.bank_account_id = a.id AND a.source <> 'manual';
UPDATE public.bank_imports i SET bank_account_id = NULL
FROM public.company_bank_accounts a WHERE i.bank_account_id = a.id AND a.source <> 'manual';
ALTER TABLE public.bank_transactions DROP CONSTRAINT IF EXISTS bank_transactions_paired_tx_fk;
ALTER TABLE public.bank_transactions DROP CONSTRAINT IF EXISTS bank_transactions_counter_account_fk;
DROP INDEX IF EXISTS public.idx_bank_transactions_transfer;
DROP INDEX IF EXISTS public.idx_bank_transactions_account;
ALTER TABLE public.bank_transactions
  DROP COLUMN IF EXISTS transfer_kind,
  DROP COLUMN IF EXISTS transfer_manual,
  DROP COLUMN IF EXISTS counter_account_id,
  DROP COLUMN IF EXISTS paired_tx_id;
DELETE FROM public.company_bank_accounts WHERE source <> 'manual';
DROP INDEX IF EXISTS public.idx_company_bank_accounts_company;
ALTER TABLE public.company_bank_accounts
  DROP COLUMN IF EXISTS kind,
  DROP COLUMN IF EXISTS source,
  DROP COLUMN IF EXISTS status;
COMMIT;
