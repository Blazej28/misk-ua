-- 055: tłumaczenia napisów interfejsu (angielski, niemiecki, rosyjski)
-- Wspólna pamięć tłumaczeń programu (nie danych firm). Czyta i pisze tylko serwer (service role).
-- Wycofanie: scripts/055-tlumaczenia-interfejsu-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS public.ui_translations (
  lang text NOT NULL CHECK (lang IN ('en', 'de', 'ru')),
  source text NOT NULL,
  text text NOT NULL,
  origin text NOT NULL DEFAULT 'ai' CHECK (origin IN ('ai', 'manual')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (lang, source)
);
ALTER TABLE public.ui_translations ENABLE ROW LEVEL SECURITY;
