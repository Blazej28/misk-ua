-- UA 207 (PL 224): Prowizja MiSK od faktur biur rachunkowych (model odsprzedaży, 8.12.2026).
--   Biuro samo ustala cenę ze swoim klientem. Od każdej faktury, którą biuro wystawi w aplikacji klientowi,
--   którego obsługuje w MiSK, MiSK zatrzymuje pct% netto (domyślnie 11%) i od razu wystawia biuru fakturę prowizyjną.
--   office_commission_offices – biura objęte prowizją (włącza superadmin, opcjonalnie własny procent);
--   office_commissions – jedna linia na fakturę biura: podstawa, procent, kwota, faktura MiSK (VAT albo KOR), status.
--   Ustawienia: system_settings 'office_commission' (domyślnie wyłączone).
-- Wycofanie: 207-prowizja-biur-ROLLBACK.sql
DO $$
DECLARE company_type text; invoice_type text;
BEGIN
  SELECT data_type INTO company_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'id';
  SELECT data_type INTO invoice_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'sales_invoices' AND column_name = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.office_commission_offices (
      company_id %1$s PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
      enabled boolean NOT NULL DEFAULT true,
      pct numeric(5,2),
      note text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  $f$, company_type);

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.office_commissions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      office_company_id %1$s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      client_company_id %1$s REFERENCES public.companies(id) ON DELETE SET NULL,
      source_invoice_id %2$s NOT NULL REFERENCES public.sales_invoices(id) ON DELETE CASCADE,
      source_number text,
      base_net numeric(14,2) NOT NULL,
      pct numeric(5,2) NOT NULL,
      amount numeric(14,2) NOT NULL,
      currency text NOT NULL DEFAULT 'PLN',
      commission_invoice_id %2$s REFERENCES public.sales_invoices(id) ON DELETE SET NULL,
      corrects_commission_id uuid REFERENCES public.office_commissions(id) ON DELETE SET NULL,
      reason text NOT NULL DEFAULT 'invoice',
      status text NOT NULL DEFAULT 'pending',
      error text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT office_commissions_reason_check CHECK (reason IN ('invoice','cancel')),
      CONSTRAINT office_commissions_status_check CHECK (status IN ('pending','issued','draft','error','skipped'))
    )
  $f$, company_type, invoice_type);
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS office_commissions_source_uq ON public.office_commissions (source_invoice_id, reason);
CREATE INDEX IF NOT EXISTS idx_office_commissions_office ON public.office_commissions (office_company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_office_commissions_invoice ON public.office_commissions (commission_invoice_id) WHERE commission_invoice_id IS NOT NULL;

ALTER TABLE public.office_commission_offices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_commissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.office_commission_offices, public.office_commissions FROM anon, authenticated;

INSERT INTO public.system_settings (key, value, description)
VALUES ('office_commission', '{"enabled":false,"pct":11,"startDate":"2026-12-08","vatRate":"20"}',
        'Prowizja MiSK od faktur biur dla obsługiwanych klientów (% netto), od kiedy, stawka VAT faktury prowizyjnej')
ON CONFLICT (key) DO NOTHING;
