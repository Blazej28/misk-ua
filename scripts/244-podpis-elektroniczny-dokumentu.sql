-- 244 (2026-12-10): Podpis elektroniczny dokumentu (Profil Zaufany / e-dowód / kwalifikowany; SK eID, UA Дія.Підпис).
--   W oknie „Podpisz pieczątką / podpisem” → „Wgraj podpisany plik”: plik podpisany poza MiSK (np. podpis.gov.pl)
--   dopina się do TEGO SAMEGO dokumentu (protokół nie ginie, zostaje spięty z mailem i fakturą).
--   PDF z podpisem (PAdES) staje się głównym plikiem dokumentu, oryginał bez podpisu zostaje w unsigned_file_*.
--   Podpis w osobnym pliku (.xml XAdES, .p7s, .asice) zapisuje się obok – główny plik bez zmian.
-- Można uruchomić wielokrotnie. Wycofanie: 244-podpis-elektroniczny-dokumentu-ROLLBACK.sql
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS e_signature text;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS e_signed_at timestamptz;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS e_signed_by text;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS e_signed_count integer;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS e_signed_file_path text;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS e_signed_file_url text;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS e_signed_file_name text;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS e_signed_mime text;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS unsigned_file_path text;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS unsigned_file_url text;
COMMENT ON COLUMN public.documents.e_signature IS 'Podpis elektroniczny wgrany do dokumentu: trusted (PZ/eID/Дія), null = brak';
COMMENT ON COLUMN public.documents.unsigned_file_url IS 'Oryginał bez podpisu elektronicznego, gdy główny plik zastąpiono podpisanym PDF';
