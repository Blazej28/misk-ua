-- ============================================================
-- 006: Etap 1 planu — pobieranie z KSeF dla każdego klienta
--      + przełącznik „jak klient fakturuje” + logowanie po stronie serwera
-- Data: 2026-11-19. NIE BYŁ URUCHAMIANY.
-- Uruchom w Supabase -> SQL Editor PO 005-ksef-constraints-scalone.sql.
-- Skrypt jest idempotentny (można go puścić drugi raz).
-- ============================================================

BEGIN;

-- 1. Karta klienta: sposób fakturowania
--    external = fakturuje w innym programie / w banku (biuro pobiera sprzedaż z KSeF)
--    in_app   = wystawia faktury w SuperKsięgowej
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS invoicing_mode text NOT NULL DEFAULT 'external';
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_invoicing_mode_check;
ALTER TABLE public.companies
  ADD CONSTRAINT companies_invoicing_mode_check CHECK (invoicing_mode IN ('external', 'in_app'));
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS invoicing_mode_changed_at timestamptz;

-- 2. Automatyczne pobieranie z KSeF (ustawienia per firma)
ALTER TABLE public.ksef_integrations
  ADD COLUMN IF NOT EXISTS auto_sync_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS auto_sync_days_back integer NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS last_auto_sync_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_auto_sync_status text,
  ADD COLUMN IF NOT EXISTS last_auto_sync_message text;

-- 3. Pobrane faktury: oznaczenia, księgowanie, XML
ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS buyer_nip text,
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS paid_amount numeric(15,2),
  ADD COLUMN IF NOT EXISTS paid_at date,
  ADD COLUMN IF NOT EXISTS booking_type text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS kpir_category text,
  ADD COLUMN IF NOT EXISTS booking_date date,
  ADD COLUMN IF NOT EXISTS booked_at timestamptz,
  ADD COLUMN IF NOT EXISTS booked_by uuid,
  ADD COLUMN IF NOT EXISTS vat_deduction text,
  ADD COLUMN IF NOT EXISTS xml_content text,
  ADD COLUMN IF NOT EXISTS xml_downloaded_at timestamptz,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS reviewed_by uuid,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

-- Import ręczny potrafi nie mieć nazwy sprzedawcy/nabywcy
ALTER TABLE public.ksef_imported_invoices ALTER COLUMN seller_name DROP NOT NULL;
ALTER TABLE public.ksef_imported_invoices ALTER COLUMN seller_nip DROP NOT NULL;
ALTER TABLE public.ksef_imported_invoices ALTER COLUMN buyer_name DROP NOT NULL;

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

CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_review ON public.ksef_imported_invoices(company_id, review_status);
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_booking ON public.ksef_imported_invoices(company_id, booking_type);

-- 4. Historia automatycznych pobrań (bez wymogu auth.users — działa z cronem)
-- Typ company_id dobieramy do typu companies.id (uuid albo text).
DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a
  WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';

  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.ksef_sync_runs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      trigger text NOT NULL DEFAULT 'cron' CHECK (trigger IN ('cron', 'manual')),
      triggered_by uuid,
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
CREATE INDEX IF NOT EXISTS idx_ksef_sync_runs_company ON public.ksef_sync_runs(company_id, started_at DESC);
ALTER TABLE public.ksef_sync_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role full access on ksef_sync_runs" ON public.ksef_sync_runs;
CREATE POLICY "Service role full access on ksef_sync_runs"
  ON public.ksef_sync_runs FOR ALL TO service_role USING (true) WITH CHECK (true);

-- 5. Logowanie: data ostatniego logowania (opcjonalne)
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;

COMMIT;

-- Sprawdzenie po uruchomieniu:
-- SELECT column_name FROM information_schema.columns
--  WHERE table_name = 'ksef_imported_invoices' ORDER BY ordinal_position;
-- SELECT invoicing_mode, count(*) FROM companies GROUP BY 1;

-- WAŻNE (bezpieczeństwo, osobno, po sprawdzeniu):
-- Tabela users jest czytana kluczem anon. Nowe logowanie już tego nie potrzebuje,
-- więc warto odebrać rolom anon/authenticated odczyt kolumny password_hash
-- (w Postgresie trzeba zabrać SELECT na tabeli i nadać go na wybrane kolumny):
--   REVOKE SELECT ON public.users FROM anon, authenticated;
--   GRANT SELECT (id, email, name, role, phone, avatar, created_at, updated_at)
--     ON public.users TO anon, authenticated;
-- Zrób to dopiero po sprawdzeniu, że żadna inna strona nie czyta users.* z przeglądarki.
