-- 195: Зберігання шин (port PL 195) – szkice przyjęcia ze zdjęć (WhatsApp i „Rozpoznaj ze zdjęcia”)
--   tire_intake_drafts – zdjęcia opon wysłane MiSCE na WhatsAppie: odczyt AI (producent, model, rozmiar, DOT,
--                        sezon, bieżnik, stan, felgi), podpis, numer telefonu, dopasowany klient. Pracownik kończy
--                        przyjęcie w panelu (Przechowalnia → Przyjmij komplet → szkic), zdjęcia przechodzą do kompletu.
--   Pliki w prywatnym magazynie „tire-photos” (folder drafts/), dostęp tylko przez serwer.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 195-przechowalnia-szkice-zdjec-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.tire_intake_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  source text NOT NULL DEFAULT 'whatsapp' CHECK (source IN ('whatsapp','app')),
  phone text,
  user_id text,
  user_name text,
  customer_id uuid REFERENCES public.tire_customers(id) ON DELETE SET NULL,
  plate text,
  caption text,
  reading jsonb NOT NULL DEFAULT '{}'::jsonb,
  photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','used','dismissed')),
  set_id uuid REFERENCES public.tire_sets(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tire_intake_drafts_open_idx ON public.tire_intake_drafts (company_id, status, created_at DESC);

ALTER TABLE public.tire_intake_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tire_intake_drafts FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on tire_intake_drafts" ON public.tire_intake_drafts;
CREATE POLICY "Service role full access on tire_intake_drafts" ON public.tire_intake_drafts FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
