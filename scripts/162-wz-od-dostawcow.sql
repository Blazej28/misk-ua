-- 162 (UA): Накладні від постачальників (WZ otrzymane od dostawców) z projektami na pozycjach → projekty na rachunku zakupowym
--   received_delivery_notes        – WZ od dostawcy (numer, data, dostawca, plik, powiązana faktura zakupowa)
--   received_delivery_note_lines   – pozycje WZ z projektem (pusto = nieopisana)
--   ksef_imported_invoices.wz_numbers   – klucze numerów WZ odczytane z faktury (KSeF Fa/WZ, uwagi, pozycje)
--   ksef_imported_invoices.wz_scanned_at – kiedy faktura była sprawdzona pod kątem numerów WZ
--   ksef_imported_invoices.wz_applied_at – kiedy projekty z WZ zostały przeniesione na fakturę
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 162-wz-od-dostawcow-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.received_delivery_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  number text NOT NULL,
  number_key text NOT NULL,
  issue_date date,
  supplier_name text,
  supplier_nip text,
  notes text,
  file_path text,
  file_name text,
  mime_type text,
  invoice_id uuid REFERENCES public.ksef_imported_invoices(id) ON DELETE SET NULL,
  matched_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rdn_company_key ON public.received_delivery_notes(company_id, number_key);
CREATE INDEX IF NOT EXISTS idx_rdn_company_date ON public.received_delivery_notes(company_id, issue_date);
CREATE INDEX IF NOT EXISTS idx_rdn_invoice ON public.received_delivery_notes(invoice_id) WHERE invoice_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.received_delivery_note_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id uuid NOT NULL REFERENCES public.received_delivery_notes(id) ON DELETE CASCADE,
  company_id text NOT NULL,
  line_no integer NOT NULL,
  name text NOT NULL DEFAULT '',
  quantity numeric(15,4),
  unit text,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (note_id, line_no)
);
CREATE INDEX IF NOT EXISTS idx_rdnl_company_project ON public.received_delivery_note_lines(company_id, project_id);

ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS wz_numbers text[];
ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS wz_scanned_at timestamptz;
ALTER TABLE public.ksef_imported_invoices ADD COLUMN IF NOT EXISTS wz_applied_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_kii_wz_numbers ON public.ksef_imported_invoices USING gin (wz_numbers) WHERE wz_numbers IS NOT NULL;

-- Dostęp tylko przez API aplikacji (service role); API sprawdza firmę, rolę i moduł Projekty.
ALTER TABLE public.received_delivery_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.received_delivery_note_lines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.received_delivery_notes FROM anon, authenticated;
REVOKE ALL ON public.received_delivery_note_lines FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on received_delivery_notes" ON public.received_delivery_notes;
CREATE POLICY "Service role full access on received_delivery_notes" ON public.received_delivery_notes
  FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on received_delivery_note_lines" ON public.received_delivery_note_lines;
CREATE POLICY "Service role full access on received_delivery_note_lines" ON public.received_delivery_note_lines
  FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
