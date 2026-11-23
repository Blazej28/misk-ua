-- Wycofanie 044: usuwa plan kont, dziennik i zapisy pełnej księgowości.
-- UWAGA: kasuje wszystkie dekrety i plan kont firm. Faktury, wyciągi i dokumenty zostają.
BEGIN;
DROP TABLE IF EXISTS public.gl_lines;
DROP TABLE IF EXISTS public.gl_entries;
DROP TABLE IF EXISTS public.gl_fiscal_years;
DROP TABLE IF EXISTS public.gl_accounts;
COMMIT;
