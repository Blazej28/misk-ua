-- Wycofanie 130: usuwa ukraińskie tłumaczenia i przywraca listę języków en/de/ru
DELETE FROM public.ui_translations WHERE lang = 'uk';
ALTER TABLE public.ui_translations DROP CONSTRAINT IF EXISTS ui_translations_lang_check;
ALTER TABLE public.ui_translations
  ADD CONSTRAINT ui_translations_lang_check CHECK (lang IN ('en', 'de', 'ru'));
