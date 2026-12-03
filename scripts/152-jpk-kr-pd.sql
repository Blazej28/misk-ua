-- 152: JPK_KR_PD (księgi rachunkowe do CIT-8)
--   gl_accounts.jpk_marker / jpk_marker2 / jpk_pd: znaczniki kont ustawione ręcznie (puste = domyślne z planu kont)
--   gl_jpk_settings: kod urzędu skarbowego i adres siedziby w układzie JPK (województwo, powiat, gmina)
-- Wymaga 044. Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 152-jpk-kr-pd-ROLLBACK.sql
BEGIN;

ALTER TABLE public.gl_accounts ADD COLUMN IF NOT EXISTS jpk_marker text;
ALTER TABLE public.gl_accounts ADD COLUMN IF NOT EXISTS jpk_marker2 text;
ALTER TABLE public.gl_accounts ADD COLUMN IF NOT EXISTS jpk_pd text;

CREATE TABLE IF NOT EXISTS public.gl_jpk_settings (
  company_id text PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  tax_office_code text CHECK (tax_office_code IS NULL OR tax_office_code ~ '^\d{4}$'),
  voivodeship text,
  county text,
  commune text,
  street text,
  house_no text,
  flat_no text,
  city text,
  postal_code text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.gl_jpk_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gl_jpk_settings FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on gl_jpk_settings" ON public.gl_jpk_settings;
CREATE POLICY "Service role full access on gl_jpk_settings" ON public.gl_jpk_settings FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
