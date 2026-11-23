-- Wycofanie 030: usuwa numer BDO z ustawień faktur.
-- Przed wycofaniem bazy wycofaj kod (poprzednie wdrożenie w Vercel).
-- Faktury już wystawione zachowują numer BDO w danych sprzedawcy (pole seller).
BEGIN;
ALTER TABLE public.invoice_settings DROP COLUMN IF EXISTS bdo_number;
COMMIT;
