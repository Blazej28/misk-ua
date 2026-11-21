-- ============================================================
-- 025: Rachunki bankowe firmy i przelewy między nimi
--   company_bank_accounts.kind    – main (główny) | additional (dodatkowy) | vat (rachunek VAT, podzielona płatność)
--   company_bank_accounts.source  – manual (dodany ręcznie) | statement (z wgranego wyciągu) | detected (rozpoznany
--                                   w operacjach jako rachunek firmy, np. rachunek VAT, na który bank przelewa VAT)
--   company_bank_accounts.status  – active | rejected („to nie jest rachunek firmy” — nie wykrywamy go ponownie)
--   bank_transactions.transfer_kind      – own (przelew własny / zasilenie) | vat (przeksięgowanie z/na rachunek VAT)
--                                          | none (użytkownik oznaczył, że to nie jest przelew własny)
--   bank_transactions.transfer_manual    – true, gdy oznaczenie ustawił użytkownik (automat go nie zmienia)
--   bank_transactions.counter_account_id – rachunek firmy po drugiej stronie przelewu
--   bank_transactions.paired_tx_id       – operacja z drugiego rachunku (druga strona tego samego przelewu)
-- Uzupełnia rachunki z dotychczasowych wyciągów (bank_imports.account_number) i przypina do nich operacje.
-- Niczego nie usuwa. Wycofanie: 025-rachunki-bankowe-ROLLBACK.sql. Idempotentny.
-- ============================================================
BEGIN;
ALTER TABLE public.company_bank_accounts ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'additional';
ALTER TABLE public.company_bank_accounts ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual';
ALTER TABLE public.company_bank_accounts ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_bank_accounts_kind_chk') THEN
    ALTER TABLE public.company_bank_accounts ADD CONSTRAINT company_bank_accounts_kind_chk CHECK (kind IN ('main', 'additional', 'vat'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_bank_accounts_source_chk') THEN
    ALTER TABLE public.company_bank_accounts ADD CONSTRAINT company_bank_accounts_source_chk CHECK (source IN ('manual', 'statement', 'detected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_bank_accounts_status_chk') THEN
    ALTER TABLE public.company_bank_accounts ADD CONSTRAINT company_bank_accounts_status_chk CHECK (status IN ('active', 'rejected'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_company_bank_accounts_company ON public.company_bank_accounts(company_id);

-- Dotychczasowe konto domyślne to rachunek główny
UPDATE public.company_bank_accounts SET kind = 'main' WHERE is_default AND kind <> 'main';

ALTER TABLE public.bank_transactions ADD COLUMN IF NOT EXISTS transfer_kind text;
ALTER TABLE public.bank_transactions ADD COLUMN IF NOT EXISTS transfer_manual boolean NOT NULL DEFAULT false;
ALTER TABLE public.bank_transactions ADD COLUMN IF NOT EXISTS counter_account_id uuid;
ALTER TABLE public.bank_transactions ADD COLUMN IF NOT EXISTS paired_tx_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_transactions_transfer_kind_chk') THEN
    ALTER TABLE public.bank_transactions ADD CONSTRAINT bank_transactions_transfer_kind_chk CHECK (transfer_kind IN ('own', 'vat', 'none'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_transactions_counter_account_fk') THEN
    ALTER TABLE public.bank_transactions ADD CONSTRAINT bank_transactions_counter_account_fk
      FOREIGN KEY (counter_account_id) REFERENCES public.company_bank_accounts(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_transactions_paired_tx_fk') THEN
    ALTER TABLE public.bank_transactions ADD CONSTRAINT bank_transactions_paired_tx_fk
      FOREIGN KEY (paired_tx_id) REFERENCES public.bank_transactions(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_bank_transactions_account ON public.bank_transactions(company_id, bank_account_id, booking_date DESC);
CREATE INDEX IF NOT EXISTS idx_bank_transactions_transfer ON public.bank_transactions(company_id, transfer_kind) WHERE transfer_kind IS NOT NULL;

-- Rachunki z dotychczasowych wyciągów (numer z wyciągu, 26 cyfr), których firma jeszcze nie ma
INSERT INTO public.company_bank_accounts (company_id, account_number, kind, source, is_default, currency)
SELECT DISTINCT i.company_id, i.account_number, 'additional', 'statement', false, 'PLN'
FROM public.bank_imports i
WHERE i.account_number ~ '^\d{26}$'
  AND NOT EXISTS (
    SELECT 1 FROM public.company_bank_accounts a
    WHERE a.company_id = i.company_id
      AND right(regexp_replace(a.account_number, '\D', '', 'g'), 26) = i.account_number
  );

-- Firma bez rachunku głównego: główny to rachunek z największą liczbą operacji z wyciągów
WITH counts AS (
  SELECT a.id, a.company_id,
    (SELECT count(*) FROM public.bank_imports i WHERE i.company_id = a.company_id
       AND i.account_number = right(regexp_replace(a.account_number, '\D', '', 'g'), 26)) AS n
  FROM public.company_bank_accounts a
  WHERE NOT EXISTS (SELECT 1 FROM public.company_bank_accounts m WHERE m.company_id = a.company_id AND m.kind = 'main')
), best AS (
  SELECT DISTINCT ON (company_id) id FROM counts ORDER BY company_id, n DESC, id
)
UPDATE public.company_bank_accounts a SET kind = 'main', is_default = true FROM best WHERE a.id = best.id;

-- Wyciągi i ich operacje przypinamy do rachunku po numerze z wyciągu
UPDATE public.bank_imports i SET bank_account_id = a.id
FROM public.company_bank_accounts a
WHERE i.bank_account_id IS NULL AND i.account_number ~ '^\d{26}$'
  AND a.company_id = i.company_id AND right(regexp_replace(a.account_number, '\D', '', 'g'), 26) = i.account_number;

UPDATE public.bank_transactions t SET bank_account_id = i.bank_account_id
FROM public.bank_imports i
WHERE t.import_id = i.id AND t.bank_account_id IS NULL AND i.bank_account_id IS NOT NULL;
COMMIT;
