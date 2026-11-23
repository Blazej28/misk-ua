-- 044: Pełna księgowość (księgi rachunkowe) dla spółek
--   gl_accounts: zakładowy plan kont firmy (syntetyka i analityka, pozycje bilansu i RZiS)
--   gl_fiscal_years: lata obrotowe (otwarty / zamknięty)
--   gl_entries: dowody księgowe w dzienniku (bufor albo zaksięgowane z numerem pozycji dziennika)
--   gl_lines: zapisy Wn / Ma na kontach (z kontrahentem i dokumentem do rozrachunków)
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 044-pelna-ksiegowosc-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.gl_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  number text NOT NULL CHECK (number ~ '^[0-9][0-9A-Za-z.-]*$'),
  name text NOT NULL,
  type text NOT NULL DEFAULT 'aktywno-pasywne' CHECK (type IN ('aktywne', 'pasywne', 'aktywno-pasywne', 'wynikowe', 'pozabilansowe')),
  bs_position text,
  bs_position_credit text,
  pl_position text,
  settlement boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);

CREATE TABLE IF NOT EXISTS public.gl_fiscal_years (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  year int NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_at timestamptz,
  closed_by text,
  PRIMARY KEY (company_id, year)
);

CREATE TABLE IF NOT EXISTS public.gl_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  year int NOT NULL,
  journal text NOT NULL DEFAULT 'PK' CHECK (journal IN ('BO', 'SPR', 'ZAK', 'BANK', 'KAS', 'PLA', 'AM', 'PK', 'ZAM')),
  entry_no int,
  doc_number text NOT NULL,
  doc_date date NOT NULL,
  operation_date date,
  booking_date date NOT NULL,
  description text NOT NULL,
  counterparty_nip text,
  counterparty_name text,
  status text NOT NULL DEFAULT 'buffer' CHECK (status IN ('buffer', 'posted')),
  source_key text,
  created_by text,
  posted_by text,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_gl_entries_source ON public.gl_entries(company_id, source_key) WHERE source_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_gl_entries_no ON public.gl_entries(company_id, year, entry_no) WHERE entry_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gl_entries_company_date ON public.gl_entries(company_id, booking_date);

CREATE TABLE IF NOT EXISTS public.gl_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  entry_id uuid NOT NULL REFERENCES public.gl_entries(id) ON DELETE CASCADE,
  account_number text NOT NULL,
  side text NOT NULL CHECK (side IN ('Wn', 'Ma')),
  amount numeric(15,2) NOT NULL CHECK (amount <> 0),
  description text,
  counterparty_nip text,
  counterparty_name text,
  settlement_doc text,
  due_date date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gl_lines_entry ON public.gl_lines(entry_id);
CREATE INDEX IF NOT EXISTS idx_gl_lines_account ON public.gl_lines(company_id, account_number);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['gl_accounts', 'gl_fiscal_years', 'gl_entries', 'gl_lines'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "Service role full access on %s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "Service role full access on %s" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

COMMIT;
