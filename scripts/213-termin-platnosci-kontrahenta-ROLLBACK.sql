-- ROLLBACK 213: usuwa tabelę indywidualnych terminów płatności kontrahentów (z jej danymi).
-- Faktury już wystawione zostają bez zmian; nowe dostaną zwykłe „X dni” z Ustawień faktur.
BEGIN;
DROP TABLE IF EXISTS public.contractor_payment_terms;
COMMIT;
