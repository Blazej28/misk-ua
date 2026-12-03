-- 151: wykształcenie pracownika (staż do wymiaru urlopu: szkoła 3–8 lat)
-- Nie zmienia istniejących danych. Wycofanie: scripts/151-wyksztalcenie-urlopy-ROLLBACK.sql
ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS education text;
