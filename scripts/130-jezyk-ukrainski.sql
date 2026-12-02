-- 130: język ukraiński w tłumaczeniach interfejsu (ui_translations.lang = 'uk')
-- Wycofanie: scripts/130-jezyk-ukrainski-ROLLBACK.sql
ALTER TABLE public.ui_translations DROP CONSTRAINT IF EXISTS ui_translations_lang_check;
ALTER TABLE public.ui_translations
  ADD CONSTRAINT ui_translations_lang_check CHECK (lang IN ('en', 'de', 'ru', 'uk'));
