-- ============================================================
-- 251: Ta sama osoba w Kadrach i na fakturach kosztowych (oraz dwa razy w Kadrach)
--   person_overlaps       – wykryte pary: osoba z Kadr ↔ sprzedawca z faktur (kind 'invoice_seller')
--                           albo dwie karty tej samej osoby w Kadrach (kind 'duplicate');
--                           status 'open' (ostrzegamy) / 'ok' („to w porządku, inna usługa” – bez ponownych ostrzeżeń)
--   person_overlap_scans  – kiedy firma była ostatnio sprawdzona (szybkie i pełne sprawdzenie)
--   attendance_workers / employees: nip, bank_account – NIP działalności i numer konta do wypłat (do dopasowania)
-- Idempotentny. Wycofanie: 251-ta-sama-osoba-kadry-faktury-ROLLBACK.sql
-- ============================================================
BEGIN;

ALTER TABLE public.attendance_workers ADD COLUMN IF NOT EXISTS nip text;
ALTER TABLE public.attendance_workers ADD COLUMN IF NOT EXISTS bank_account text;
ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS nip text;
ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS bank_account text;

DO $$
DECLARE id_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO id_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.person_overlaps (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      kind text NOT NULL CHECK (kind IN ('invoice_seller', 'duplicate')),
      person_kind text NOT NULL CHECK (person_kind IN ('attendance', 'employee')),
      person_id uuid NOT NULL,
      person_label text,
      other_key text NOT NULL,
      other_label text,
      other_nip text,
      match_kinds text[] NOT NULL DEFAULT '{}',
      strength text NOT NULL DEFAULT 'likely' CHECK (strength IN ('sure', 'likely')),
      invoice_ids uuid[] NOT NULL DEFAULT '{}',
      invoice_total numeric(14,2) NOT NULL DEFAULT 0,
      last_invoice_date date,
      status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ok')),
      ok_note text,
      ok_by text,
      ok_by_name text,
      ok_at timestamptz,
      notified_at timestamptz,
      gone_at timestamptz,
      first_seen_at timestamptz NOT NULL DEFAULT now(),
      last_seen_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (company_id, kind, person_kind, person_id, other_key)
    )$f$, id_type);
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.person_overlap_scans (
      company_id %s PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
      scanned_at timestamptz,
      full_scanned_at timestamptz
    )$f$, id_type);
END $$;

CREATE INDEX IF NOT EXISTS idx_person_overlaps_company_open ON public.person_overlaps (company_id) WHERE status = 'open' AND gone_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_person_overlaps_invoices ON public.person_overlaps USING gin (invoice_ids);
CREATE INDEX IF NOT EXISTS idx_person_overlaps_person ON public.person_overlaps (person_kind, person_id);

-- Dostęp tylko przez API aplikacji (service_role)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['person_overlaps', 'person_overlap_scans']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

COMMIT;
