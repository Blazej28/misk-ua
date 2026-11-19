-- ============================================================
-- 007: Etap 1 w jednym skrypcie (zamiast 001 + 005 + 006) dla bazy, w której:
--   - nie ma tabel ksef_imported_invoices i ksef_sync_runs,
--   - companies.id jest typu text,
--   - CHECK-i ksef_integrations są już ujednolicone (005 niepotrzebny).
-- Idempotentny: można uruchomić drugi raz. Całość w jednej transakcji.
-- Typ company_id jest brany z companies.id, więc działa też przy uuid.
-- Kolumny z id użytkownika są typu text (users.id bywa tekstem).
-- RLS włączony bez polityk dla anon/authenticated: dostęp wyłącznie przez
-- API aplikacji (klucz service_role), które sprawdza uprawnienia samo.
-- ============================================================

BEGIN;

-- 1. Karta klienta: sposób fakturowania
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS invoicing_mode text NOT NULL DEFAULT 'external';
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_invoicing_mode_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_invoicing_mode_check
  CHECK (invoicing_mode IN ('external', 'in_app'));
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS invoicing_mode_changed_at timestamptz;

-- 2. ksef_integrations: kolumny używane przez kod
ALTER TABLE public.ksef_integrations
  ADD COLUMN IF NOT EXISTS access_token text,
  ADD COLUMN IF NOT EXISTS refresh_token text,
  ADD COLUMN IF NOT EXISTS token_valid_until timestamptz,
  ADD COLUMN IF NOT EXISTS last_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_sync_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_error text,
  ADD COLUMN IF NOT EXISTS auto_sync_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS auto_sync_days_back integer NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS last_auto_sync_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_auto_sync_status text,
  ADD COLUMN IF NOT EXISTS last_auto_sync_message text;

-- 3. Tabele ksef_imported_invoices i ksef_sync_runs (typ company_id = typ companies.id)
DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a
  WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.ksef_imported_invoices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      ksef_number text NOT NULL,
      invoice_number text NOT NULL,
      issue_date date,
      invoicing_date timestamptz,
      acquisition_date timestamptz,
      permanent_storage_date timestamptz,
      seller_nip text,
      seller_name text,
      buyer_identifier_type text,
      buyer_identifier_value text,
      buyer_nip text,
      buyer_name text,
      net_amount numeric(15,2) NOT NULL DEFAULT 0,
      vat_amount numeric(15,2) NOT NULL DEFAULT 0,
      gross_amount numeric(15,2) NOT NULL DEFAULT 0,
      currency text DEFAULT 'PLN',
      invoicing_mode text,
      invoice_type text,
      form_code text,
      is_self_invoicing boolean DEFAULT false,
      has_attachment boolean DEFAULT false,
      invoice_hash text,
      subject_type text NOT NULL CHECK (subject_type IN ('Subject1', 'Subject2')),
      status text NOT NULL DEFAULT 'imported' CHECK (status IN ('imported', 'processed', 'exported')),
      notes text,
      tags text[],
      imported_at timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (company_id, ksef_number)
    )$f$, id_type);

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.ksef_sync_runs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      trigger text NOT NULL DEFAULT 'cron' CHECK (trigger IN ('cron', 'manual')),
      triggered_by text,
      started_at timestamptz NOT NULL DEFAULT now(),
      finished_at timestamptz,
      status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'partial', 'error')),
      date_from timestamptz,
      date_to timestamptz,
      fetched_count integer NOT NULL DEFAULT 0,
      created_count integer NOT NULL DEFAULT 0,
      message text
    )$f$, id_type);
END $$;

-- 4. ksef_imported_invoices: oznaczenia, płatność, księgowanie, XML (etap 1)
ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS paid_amount numeric(15,2),
  ADD COLUMN IF NOT EXISTS paid_at date,
  ADD COLUMN IF NOT EXISTS booking_type text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS kpir_category text,
  ADD COLUMN IF NOT EXISTS booking_date date,
  ADD COLUMN IF NOT EXISTS booked_at timestamptz,
  ADD COLUMN IF NOT EXISTS booked_by text,
  ADD COLUMN IF NOT EXISTS vat_deduction text,
  ADD COLUMN IF NOT EXISTS xml_content text,
  ADD COLUMN IF NOT EXISTS xml_downloaded_at timestamptz,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS reviewed_by text,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_review_status_check;
ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_review_status_check
  CHECK (review_status IN ('new', 'accepted', 'to_clarify', 'rejected', 'hidden'));
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_payment_status_check;
ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_payment_status_check
  CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'transfer_ordered'));
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_booking_type_check;
ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_booking_type_check
  CHECK (booking_type IN ('none', 'cost', 'revenue'));
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_source_check;
ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_source_check
  CHECK (source IN ('manual', 'auto'));

-- 5. Indeksy
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_company ON public.ksef_imported_invoices(company_id, subject_type, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_review ON public.ksef_imported_invoices(company_id, review_status);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_booking ON public.ksef_imported_invoices(company_id, booking_type);
CREATE INDEX IF NOT EXISTS idx_ksef_sync_runs_company ON public.ksef_sync_runs(company_id, started_at DESC);

-- 6. RLS: włączony, dostęp tylko dla service_role (API aplikacji)
ALTER TABLE public.ksef_imported_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ksef_sync_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role full access on ksef_imported_invoices" ON public.ksef_imported_invoices;
CREATE POLICY "Service role full access on ksef_imported_invoices"
  ON public.ksef_imported_invoices FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on ksef_sync_runs" ON public.ksef_sync_runs;
CREATE POLICY "Service role full access on ksef_sync_runs"
  ON public.ksef_sync_runs FOR ALL TO service_role USING (true) WITH CHECK (true);

-- 7. Logowanie: data ostatniego logowania
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;

COMMIT;

-- Kontrola (pokaże „jest” przy obu nowych tabelach i liczbę kolumn):
SELECT t AS tabela,
       CASE WHEN to_regclass('public.' || t) IS NULL THEN 'BRAK' ELSE 'jest' END AS stan,
       (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = t) AS kolumn
FROM unnest(ARRAY['ksef_imported_invoices', 'ksef_sync_runs']) AS t
UNION ALL
SELECT 'companies.invoicing_mode', CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'invoicing_mode') THEN 'jest' ELSE 'BRAK' END, NULL
UNION ALL
SELECT 'ksef_integrations.auto_sync_enabled', CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ksef_integrations' AND column_name = 'auto_sync_enabled') THEN 'jest' ELSE 'BRAK' END, NULL;
