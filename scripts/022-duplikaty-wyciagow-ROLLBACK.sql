-- Wycofanie 022: przywraca poprzednie klucze duplikatów i usuwa nowe kolumny. Operacje zostają.
-- Operacje zapisane po migracji (bez dedupe_key_v1) zachowują nowy klucz v2.
BEGIN;
UPDATE public.bank_transactions SET dedupe_key = dedupe_key_v1 WHERE dedupe_key_v1 IS NOT NULL;
ALTER TABLE public.bank_transactions DROP COLUMN IF EXISTS dedupe_key_v1;
DROP INDEX IF EXISTS public.idx_bank_imports_file_hash;
ALTER TABLE public.bank_imports DROP COLUMN IF EXISTS file_hash;
ALTER TABLE public.bank_imports DROP COLUMN IF EXISTS account_number;
COMMIT;
