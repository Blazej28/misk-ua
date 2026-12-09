-- UA 217: Pieczątki i podpisy odwzorowane (Ustawienia → „Печатки та підписи”, „Підписати печаткою / підписом” na PDF).
--   company_stamps      – skan pieczątki firmowej / podpisu odręcznego / pieczątki z podpisem (PNG bez tła),
--                         allowed_user_ids = osoby, które mogą go używać (udostępnia Właściciel/Administrator),
--   company_stamp_uses  – historia: kto, kiedy, którymi pieczątkami podpisał który dokument (+ odcisk SHA-256 pliku),
--   magazyn „company-stamps” – prywatny, obrazy oddaje tylko API po sprawdzeniu uprawnień.
--   Dostęp wyłącznie przez serwer (service role): RLS włączone bez polityk, brak praw anon/authenticated.
--   Tylko nowe obiekty – istniejące dane bez zmian. Wycofanie: 217-pieczatki-i-podpisy-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.company_stamps (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  kind             TEXT NOT NULL DEFAULT 'stamp' CHECK (kind IN ('stamp', 'signature', 'stamp_signature')),
  label            TEXT NOT NULL,
  person_name      TEXT,
  person_function  TEXT,
  storage_path     TEXT NOT NULL,
  width_px         INTEGER,
  height_px        INTEGER,
  width_mm         NUMERIC(5,1) NOT NULL DEFAULT 40,
  allowed_user_ids UUID[] NOT NULL DEFAULT '{}',
  created_by       UUID,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ,
  deleted_at       TIMESTAMPTZ,
  deleted_by       UUID
);
CREATE INDEX IF NOT EXISTS company_stamps_company_idx ON public.company_stamps (company_id) WHERE deleted_at IS NULL;
COMMENT ON TABLE public.company_stamps IS 'Pieczątki i podpisy odwzorowane (skany PNG) do wstawiania na PDF; to nie jest podpis kwalifikowany';

CREATE TABLE IF NOT EXISTS public.company_stamp_uses (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id      UUID,
  stamp_ids    UUID[] NOT NULL DEFAULT '{}',
  source_kind  TEXT NOT NULL,          -- document | hr_document | upload
  source_id    UUID,
  source_name  TEXT,
  result_kind  TEXT NOT NULL,          -- document | hr_document
  result_id    UUID,
  file_name    TEXT,
  file_sha256  TEXT,
  placements   JSONB,
  ip           TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS company_stamp_uses_company_idx ON public.company_stamp_uses (company_id, created_at DESC);
COMMENT ON TABLE public.company_stamp_uses IS 'Historia podpisów pieczątką/podpisem odwzorowanym: kto, kiedy, jaki dokument';

ALTER TABLE public.company_stamps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_stamp_uses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_stamps FROM anon, authenticated;
REVOKE ALL ON public.company_stamp_uses FROM anon, authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('company-stamps', 'company-stamps', false, 2097152, ARRAY['image/png'])
ON CONFLICT (id) DO NOTHING;

COMMIT;
