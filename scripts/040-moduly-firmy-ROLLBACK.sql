-- Wycofanie 040: usuwa listę wyłączonych modułów (wszystkie moduły znów włączone u wszystkich firm).
ALTER TABLE public.companies DROP COLUMN IF EXISTS disabled_modules;
