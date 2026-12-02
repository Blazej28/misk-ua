-- 123: Przetargi publiczne (Faktury i sprzedaż → Oferty → „Przetargi”)
--   public_tenders: ogłoszenia z darmowych, publicznych źródeł (e-Zamówienia / BZP, TED UE) – wspólne dla wszystkich firm,
--     pobierane codziennie rano (/api/cron/tenders). Bez dubli: unikalne (source, source_id).
--     Wyniki postępowań (kto wygrał, za ile) z ogłoszeń o wyniku BZP dopisywane do przetargu (result_*).
--   public_tender_sync: stan pobierania (kursor) dla każdego źródła.
--   public_tender_marks: oznaczenia firmy (obserwuję / składamy ofertę / ukryty).
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 123-przetargi-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS public.public_tenders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL CHECK (source IN ('bzp', 'ted')),
  source_id text NOT NULL,
  kind text NOT NULL DEFAULT 'notice' CHECK (kind IN ('notice', 'result')),
  tender_id text,
  title text NOT NULL,
  description text,
  buyer_name text,
  buyer_city text,
  buyer_province text,
  buyer_nip text,
  order_type text,
  cpv_main text,
  cpv_codes text[] NOT NULL DEFAULT '{}',
  category text,
  published_at timestamptz NOT NULL,
  deadline_at timestamptz,
  value_amount numeric(16,2),
  value_currency text,
  wadium_amount numeric(16,2),
  below_eu boolean,
  notice_url text,
  notice_pdf_url text,
  procedure_url text,
  submission_url text,
  documents jsonb NOT NULL DEFAULT '[]'::jsonb,
  result_status text,
  result_winner text,
  result_price numeric(16,2),
  result_offers int,
  result_min_price numeric(16,2),
  result_max_price numeric(16,2),
  result_published_at timestamptz,
  result_notice_url text,
  dedupe_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, source_id)
);
CREATE INDEX IF NOT EXISTS idx_public_tenders_deadline ON public.public_tenders(deadline_at);
CREATE INDEX IF NOT EXISTS idx_public_tenders_published ON public.public_tenders(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_public_tenders_tender_id ON public.public_tenders(tender_id);
CREATE INDEX IF NOT EXISTS idx_public_tenders_dedupe ON public.public_tenders(dedupe_key);
ALTER TABLE public.public_tenders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.public_tenders FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on public_tenders" ON public.public_tenders;
CREATE POLICY "Service role full access on public_tenders" ON public.public_tenders FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.public_tender_sync (
  source text PRIMARY KEY,
  cursor_at timestamptz,
  last_run_at timestamptz,
  last_result jsonb
);
ALTER TABLE public.public_tender_sync ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.public_tender_sync FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on public_tender_sync" ON public.public_tender_sync;
CREATE POLICY "Service role full access on public_tender_sync" ON public.public_tender_sync FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.public_tender_marks (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  tender_id uuid NOT NULL REFERENCES public.public_tenders(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('watch', 'bid', 'hidden')),
  created_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, tender_id)
);
ALTER TABLE public.public_tender_marks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.public_tender_marks FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on public_tender_marks" ON public.public_tender_marks;
CREATE POLICY "Service role full access on public_tender_marks" ON public.public_tender_marks FOR ALL TO service_role USING (true) WITH CHECK (true);
