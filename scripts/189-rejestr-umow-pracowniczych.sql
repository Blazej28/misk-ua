-- 189: Rejestr umów pracowniczych i aneksów (Kadry → Umowy → „Rejestr umów i aneksów”).
--   Każda umowa i każdy aneks to osobny wiersz z historią: projekt → do podpisania → podpisana
--   (obowiązująca / wygasająca / zakończona program liczy z dat). Wygenerowana umowa NIGDY nie jest
--   oznaczana jako podpisana automatycznie – dopiero skan podpisanej umowy albo ręczne oznaczenie.
--   Szablony firmy dostają zatwierdzenie (kto i kiedy) – do umowy idzie zatwierdzony albo wzór programu.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 189-rejestr-umow-pracowniczych-ROLLBACK.sql
DO $$
DECLARE company_type text; worker_type text;
BEGIN
  SELECT data_type INTO company_type FROM information_schema.columns WHERE table_schema='public' AND table_name='companies' AND column_name='id';
  SELECT data_type INTO worker_type FROM information_schema.columns WHERE table_schema='public' AND table_name='attendance_workers' AND column_name='id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.hr_contract_register (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %1$s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      worker_id %2$s NOT NULL REFERENCES public.attendance_workers(id) ON DELETE CASCADE,
      parent_id uuid REFERENCES public.hr_contract_register(id) ON DELETE CASCADE,
      doc_type text NOT NULL DEFAULT 'contract' CHECK (doc_type IN ('contract','annex')),
      kind text NOT NULL CHECK (kind IN ('civil_law','employment_contract')),
      number text,
      status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','to_sign','signed','terminated')),
      start_date date,
      end_date date,
      params jsonb NOT NULL DEFAULT '{}'::jsonb,
      missing text[] NOT NULL DEFAULT '{}',
      template_id text,
      template_name text,
      legal_review boolean NOT NULL DEFAULT true,
      body text,
      filled_text text,
      pdf_document_id uuid REFERENCES public.attendance_worker_documents(id) ON DELETE SET NULL,
      scan_document_id uuid REFERENCES public.attendance_worker_documents(id) ON DELETE SET NULL,
      source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','whatsapp','miska')),
      created_by text,
      approved_by text,
      approved_at timestamptz,
      signed_at timestamptz,
      signed_by text,
      terminated_at date,
      terminated_by text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, company_type, worker_type);
END $$;
CREATE INDEX IF NOT EXISTS idx_hr_contract_register_company ON public.hr_contract_register(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hr_contract_register_worker ON public.hr_contract_register(worker_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hr_contract_register_parent ON public.hr_contract_register(parent_id);
CREATE INDEX IF NOT EXISTS idx_hr_contract_register_end ON public.hr_contract_register(end_date) WHERE status = 'signed';
ALTER TABLE public.hr_contract_register ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hr_contract_register FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on hr_contract_register" ON public.hr_contract_register;
CREATE POLICY "Service role full access on hr_contract_register" ON public.hr_contract_register FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.hr_contract_templates ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE public.hr_contract_templates ADD COLUMN IF NOT EXISTS approved_by text;
