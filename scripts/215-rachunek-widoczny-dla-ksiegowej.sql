-- 215: czy księgowa widzi rachunek firmy (saldo, kafelek, historię operacji / wyciągi).
--   company_bank_accounts.accountant_access:
--     NULL  = ustawienie domyślne: księgowa widzi rachunek tylko w firmie z pełną księgowością (ТОВ, АТ);
--             u ФОП (єдиний податок, книга обліку) i firmie bez wybranej formy – nie widzi,
--     true  = właściciel udostępnił rachunek księgowej („Pokaż księgowej ten rachunek”),
--     false = właściciel ukrył rachunek przed księgową.
--   Tylko nowa kolumna (pusta) – istniejące dane bez zmian. Wycofanie: 215-rachunek-widoczny-dla-ksiegowej-ROLLBACK.sql
BEGIN;
ALTER TABLE public.company_bank_accounts
  ADD COLUMN IF NOT EXISTS accountant_access BOOLEAN;
COMMENT ON COLUMN public.company_bank_accounts.accountant_access IS 'Księgowa widzi saldo i operacje rachunku: NULL = wg formy firmy (pełna księgowość tak, JDG nie), true/false = wybór właściciela';
COMMIT;
