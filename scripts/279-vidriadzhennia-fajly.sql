-- 279: Delegowanie za granicę, etap 2: pliki przy delegowaniu (skan довідки про соцстрахування, potwierdzenie zgłoszenia
-- w kraju docelowym) i propozycja danych odczytanych przez MiSKĘ ze skanu (zatwierdza osoba z Kadrami). Tylko nowe kolumny, można uruchomić ponownie.
-- Wycofanie: 279-vidriadzhennia-fajly-ROLLBACK.sql
ALTER TABLE public.hr_postings ADD COLUMN IF NOT EXISTS files jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.hr_postings ADD COLUMN IF NOT EXISTS ai_proposal jsonb;
ALTER TABLE public.hr_postings ADD COLUMN IF NOT EXISTS source text;
