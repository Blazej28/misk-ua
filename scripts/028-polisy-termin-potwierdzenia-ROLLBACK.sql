-- Wycofanie 028 (usuwa tylko termin dołączenia potwierdzenia i dzień ostatniego przypomnienia).
BEGIN;
ALTER TABLE public.insurance_policies
  DROP COLUMN IF EXISTS payment_due_date,
  DROP COLUMN IF EXISTS payment_reminder_sent_on;
COMMIT;
