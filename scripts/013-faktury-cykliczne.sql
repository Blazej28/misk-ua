-- ============================================================
-- 013: Faktury cykliczne
--   recurring_invoices – harmonogram powielania faktury wzorcowej
--   sales_invoices.recurring_id – faktura utworzona z harmonogramu
-- Idempotentny.
-- ============================================================
DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.recurring_invoices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      template_invoice_id uuid REFERENCES public.sales_invoices(id) ON DELETE SET NULL,
      name text NOT NULL,
      frequency text NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('weekly', 'monthly', 'quarterly', 'yearly')),
      interval_count integer NOT NULL DEFAULT 1 CHECK (interval_count BETWEEN 1 AND 12),
      next_run date NOT NULL,
      anchor_day integer,
      end_date date,
      max_count integer,
      generated_count integer NOT NULL DEFAULT 0,
      sale_date_mode text NOT NULL DEFAULT 'issue' CHECK (sale_date_mode IN ('issue', 'prev_month_end', 'month_end')),
      payment_days integer NOT NULL DEFAULT 14,
      auto_issue boolean NOT NULL DEFAULT true,
      auto_ksef boolean NOT NULL DEFAULT false,
      auto_email boolean NOT NULL DEFAULT false,
      active boolean NOT NULL DEFAULT true,
      last_run_at timestamptz,
      last_invoice_id uuid,
      last_error text,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, id_type);
END $$;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS recurring_id uuid;
CREATE INDEX IF NOT EXISTS idx_recurring_invoices_due ON public.recurring_invoices(active, next_run);
CREATE INDEX IF NOT EXISTS idx_recurring_invoices_company ON public.recurring_invoices(company_id);
ALTER TABLE public.recurring_invoices ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'recurring_invoices' AND policyname = 'Service role full access on recurring_invoices') THEN
    CREATE POLICY "Service role full access on recurring_invoices" ON public.recurring_invoices FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;
