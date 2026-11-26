-- Wycofanie 064: usuwa pakiety kont prywatnych i historię pytań do MiSKI w koncie prywatnym
BEGIN;
DROP TABLE IF EXISTS public.personal_ai_usage;
DROP TABLE IF EXISTS public.personal_plans;
COMMIT;
