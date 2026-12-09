-- UA 216: znaczek „dopasowane automatycznie” przy operacjach z wyciągu i blokada ponownego auto-dopasowania po „Cofnij”.
-- auto_matched_at: kiedy MiSK sam połączył operację z fakturą (import, pobranie z banku, „Dopasuj ponownie”, co godzinę).
-- auto_match_blocked: ktoś cofnął dopasowanie – automat już tej operacji sam nie łączy.
BEGIN;
ALTER TABLE public.bank_transactions
  ADD COLUMN IF NOT EXISTS auto_matched_at timestamptz,
  ADD COLUMN IF NOT EXISTS auto_match_blocked boolean NOT NULL DEFAULT false;
COMMIT;
