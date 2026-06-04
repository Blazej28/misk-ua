-- ============================================================================
-- KSEF IMPORT LOGS TABLE
-- Tracks all KSeF synchronization operations
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ksef_import_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'failed', 'cancelled')),
  imported_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  error_message text,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_ksef_import_logs_company_id ON public.ksef_import_logs(company_id);
CREATE INDEX IF NOT EXISTS idx_ksef_import_logs_user_id ON public.ksef_import_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_ksef_import_logs_status ON public.ksef_import_logs(status);
CREATE INDEX IF NOT EXISTS idx_ksef_import_logs_started_at ON public.ksef_import_logs(started_at DESC);

-- Enable RLS
ALTER TABLE public.ksef_import_logs ENABLE ROW LEVEL SECURITY;

-- Service role full access
CREATE POLICY "Service role full access on ksef_import_logs"
ON public.ksef_import_logs FOR ALL
TO service_role
USING (true)
WITH CHECK (true);

-- Users can view logs for their companies
CREATE POLICY "Users can view their company import logs"
ON public.ksef_import_logs FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id = auth.uid()
  )
);

-- Accountants and admins can create logs
CREATE POLICY "Accountants can create import logs"
ON public.ksef_import_logs FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.users 
    WHERE id = auth.uid() 
    AND role IN ('accountant', 'admin')
  )
  AND company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id = auth.uid()
  )
);

-- ============================================================================
-- ADD KSEF FIELDS TO DOCUMENTS TABLE (if not exists)
-- ============================================================================

-- Add source field to track where document came from
ALTER TABLE public.documents 
ADD COLUMN IF NOT EXISTS source text;

-- Add external_id for deduplication
ALTER TABLE public.documents 
ADD COLUMN IF NOT EXISTS external_id text;

-- Add KSeF specific fields
ALTER TABLE public.documents 
ADD COLUMN IF NOT EXISTS ksef_number text;

ALTER TABLE public.documents 
ADD COLUMN IF NOT EXISTS ksef_received_at timestamptz;

ALTER TABLE public.documents 
ADD COLUMN IF NOT EXISTS raw_ksef_payload jsonb;

-- Index for deduplication check
CREATE INDEX IF NOT EXISTS idx_documents_company_ksef_number 
ON public.documents(company_id, ksef_number) 
WHERE ksef_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_documents_company_external_id 
ON public.documents(company_id, external_id) 
WHERE external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_documents_source 
ON public.documents(source) 
WHERE source IS NOT NULL;

-- ============================================================================
-- ADD KSEF FIELDS TO INVOICES TABLE (if exists and needs them)
-- ============================================================================

ALTER TABLE public.invoices 
ADD COLUMN IF NOT EXISTS source text;

ALTER TABLE public.invoices 
ADD COLUMN IF NOT EXISTS external_id text;

ALTER TABLE public.invoices 
ADD COLUMN IF NOT EXISTS ksef_number text;

ALTER TABLE public.invoices 
ADD COLUMN IF NOT EXISTS ksef_received_at timestamptz;

ALTER TABLE public.invoices 
ADD COLUMN IF NOT EXISTS raw_ksef_payload jsonb;

-- Index for deduplication
CREATE INDEX IF NOT EXISTS idx_invoices_company_ksef_number 
ON public.invoices(company_id, ksef_number) 
WHERE ksef_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_company_external_id 
ON public.invoices(company_id, external_id) 
WHERE external_id IS NOT NULL;

-- ============================================================================
-- COMMENT ON TABLES
-- ============================================================================

COMMENT ON TABLE public.ksef_import_logs IS 'Tracks KSeF invoice synchronization operations';
COMMENT ON COLUMN public.ksef_import_logs.status IS 'pending, in_progress, completed, failed, cancelled';
COMMENT ON COLUMN public.ksef_import_logs.metadata IS 'Additional sync metadata (date range, filters, etc.)';

COMMENT ON COLUMN public.documents.source IS 'Source of document: manual, whatsapp, ksef, email, etc.';
COMMENT ON COLUMN public.documents.external_id IS 'External system ID for deduplication';
COMMENT ON COLUMN public.documents.ksef_number IS 'KSeF invoice number (numer KSeF)';
COMMENT ON COLUMN public.documents.ksef_received_at IS 'When invoice was received in KSeF';
COMMENT ON COLUMN public.documents.raw_ksef_payload IS 'Raw KSeF API response for this document';
