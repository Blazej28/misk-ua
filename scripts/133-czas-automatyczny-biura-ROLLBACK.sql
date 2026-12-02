-- Wycofanie 133: czas liczony automatycznie (usuwa zebrane sekundy) i rodzaje „spotkanie” / „telefon”
-- (wpisy spotkań i telefonów zostają jako zwykłe ręczne wpisy czasu)
DROP FUNCTION IF EXISTS public.office_time_auto_add(text, text, date, integer);
DROP TABLE IF EXISTS public.office_time_auto;
UPDATE public.office_time_entries SET source = 'manual' WHERE source IN ('meeting', 'phone');
ALTER TABLE public.office_time_entries DROP CONSTRAINT IF EXISTS office_time_entries_source_check;
ALTER TABLE public.office_time_entries
  ADD CONSTRAINT office_time_entries_source_check CHECK (source IN ('timer', 'manual', 'activity'));
