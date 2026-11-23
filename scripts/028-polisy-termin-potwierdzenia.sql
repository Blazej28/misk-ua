-- 028: „Dołączę potwierdzenie płatności później (do 7 dni)” w „Moje polisy”.
--  * payment_due_date – do kiedy trzeba dołączyć potwierdzenie (data dodania + 7 dni),
--  * payment_reminder_sent_on – dzień ostatniego codziennego przypomnienia.
-- Tylko nowe, puste kolumny. Wycofanie: scripts/028-polisy-termin-potwierdzenia-ROLLBACK.sql
BEGIN;
ALTER TABLE public.insurance_policies
  ADD COLUMN IF NOT EXISTS payment_due_date DATE,
  ADD COLUMN IF NOT EXISTS payment_reminder_sent_on DATE;
COMMIT;
