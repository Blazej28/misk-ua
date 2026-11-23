-- Wycofanie 034: usuwa zamknięcia miesięcy i listę zmian po zamknięciu.
-- Przed wycofaniem bazy wycofaj kod (poprzednie wdrożenie w Vercel).
BEGIN;
DROP TABLE IF EXISTS public.month_closing_changes;
DROP TABLE IF EXISTS public.month_closings;
COMMIT;
