-- Wycofanie 146: liczniki dokumentów przy kliencie biura (usuwa funkcję liczącą i zapamiętane ukryte liczniki)
DROP FUNCTION IF EXISTS public.office_document_counters(text[], date, date);
ALTER TABLE public.office_time_settings DROP COLUMN IF EXISTS hidden_counters;
