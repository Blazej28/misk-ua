-- Migration for KSeF invoice processing with full XML parsing and item-level storage
-- Adds fields to invoices table, creates invoice_items and processing logs tables

-- ============ ALTER INVOICES TABLE ============

ALTER TABLE public.invoices
ADD COLUMN IF NOT EXISTS direction text CHECK (direction IN ('sales', 'purchase', 'unknown')),
ADD COLUMN IF NOT EXISTS source text CHECK (source IN ('manual', 'ai', 'whatsapp', 'ksef', 'ocr', 'email', 'import', 'upload')),
ADD COLUMN IF NOT EXISTS external_id text,

-- KSeF fields
ADD COLUMN IF NOT EXISTS ksef_number text,
ADD COLUMN IF NOT EXISTS ksef_session_id text,
ADD COLUMN IF NOT EXISTS ksef_received_at timestamptz,
ADD COLUMN IF NOT EXISTS ksef_downloaded_at timestamptz,
ADD COLUMN IF NOT EXISTS ksef_sent_at timestamptz,

-- Seller/Buyer/Contractor
ADD COLUMN IF NOT EXISTS seller_name text,
ADD COLUMN IF NOT EXISTS seller_nip text,
ADD COLUMN IF NOT EXISTS seller_address text,

ADD COLUMN IF NOT EXISTS buyer_name text,
ADD COLUMN IF NOT EXISTS buyer_nip text,
ADD COLUMN IF NOT EXISTS buyer_address text,

ADD COLUMN IF NOT EXISTS contractor_name text,
ADD COLUMN IF NOT EXISTS contractor_nip text,

-- Storage
ADD COLUMN IF NOT EXISTS original_file_url text,

-- Raw data
ADD COLUMN IF NOT EXISTS raw_ksef_payload jsonb,
ADD COLUMN IF NOT EXISTS raw_xml text,
ADD COLUMN IF NOT EXISTS parser_version text,
ADD COLUMN IF NOT EXISTS parser_warnings jsonb;

-- ============ CREATE INVOICE_ITEMS TABLE ============

CREATE TABLE IF NOT EXISTS public.invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,

  line_number integer,
  name text NOT NULL,
  description text,
  quantity numeric(12,4),
  unit text,

  net_price numeric(12,2),
  vat_rate numeric(8,2),
  net_amount numeric(12,2),
  vat_amount numeric(12,2),
  gross_amount numeric(12,2),

  raw_line jsonb,

  created_at timestamptz DEFAULT now(),
  UNIQUE(invoice_id, line_number)
);

-- ============ CREATE PROCESSING LOGS TABLE ============

CREATE TABLE IF NOT EXISTS public.ksef_invoice_processing_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  import_log_id uuid REFERENCES public.ksef_import_logs(id) ON DELETE SET NULL,
  invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,

  ksef_number text,
  invoice_number text,

  step text NOT NULL,
  status text NOT NULL CHECK (status IN ('success', 'warning', 'error')),
  message text,

  error_code text,
  error_details jsonb,
  raw_response jsonb,

  created_at timestamptz DEFAULT now()
);

-- ============ CREATE INDICES ============

CREATE INDEX IF NOT EXISTS idx_invoices_company_ksef_number
ON public.invoices(company_id, ksef_number)
WHERE ksef_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_company_external_id
ON public.invoices(company_id, external_id)
WHERE external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_company_source
ON public.invoices(company_id, source);

CREATE INDEX IF NOT EXISTS idx_invoices_direction
ON public.invoices(direction);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id
ON public.invoice_items(invoice_id);

CREATE INDEX IF NOT EXISTS idx_ksef_invoice_processing_logs_company
ON public.ksef_invoice_processing_logs(company_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ksef_invoice_processing_logs_import
ON public.ksef_invoice_processing_logs(import_log_id);

CREATE INDEX IF NOT EXISTS idx_ksef_invoice_processing_logs_step
ON public.ksef_invoice_processing_logs(step, status);

-- ============ RLS POLICIES ============

-- invoice_items - accessible only for invoices user can see
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view invoice_items for their companies" ON public.invoice_items
FOR SELECT USING (
  invoice_id IN (
    SELECT id FROM public.invoices 
    WHERE company_id IN (
      SELECT company_id FROM public.company_users 
      WHERE user_id = auth.uid()
    )
  )
);

CREATE POLICY "Service role can manage invoice_items" ON public.invoice_items
FOR ALL USING (auth.role() = 'service_role');

-- ksef_invoice_processing_logs - accessible only for their companies
ALTER TABLE public.ksef_invoice_processing_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view processing logs for their companies" ON public.ksef_invoice_processing_logs
FOR SELECT USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id = auth.uid()
  )
);

CREATE POLICY "Service role can manage processing logs" ON public.ksef_invoice_processing_logs
FOR ALL USING (auth.role() = 'service_role');
