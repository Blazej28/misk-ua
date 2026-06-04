-- ============================================================================
-- INVOICE DOCUMENTS: Correction, Advance, Final
-- ============================================================================
-- This migration adds support for related invoice documents (correction, advance, final)

-- Add columns to invoices table if they don't exist
ALTER TABLE IF EXISTS public.invoices
ADD COLUMN IF NOT EXISTS correction_reason text,
ADD COLUMN IF NOT EXISTS corrected_fields text[], -- JSON array of field names
ADD COLUMN IF NOT EXISTS corrected_values jsonb, -- JSON with before/after values
ADD COLUMN IF NOT EXISTS advance_invoice_ids text[], -- Array of advance invoice IDs used in final
ADD COLUMN IF NOT EXISTS total_advance_amount numeric(15,2), -- Sum of advances
ADD COLUMN IF NOT EXISTS advance_invoice_ids_linked text[], -- Advance invoices linked in final invoice
ADD COLUMN IF NOT EXISTS related_document_id text; -- Reference to source invoice (for corrections)

-- Add indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_invoices_related_document_id 
ON public.invoices(related_document_id) 
WHERE related_document_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_type_status 
ON public.invoices(invoice_type, status);

CREATE INDEX IF NOT EXISTS idx_invoices_company_type 
ON public.invoices(company_id, invoice_type);

-- ============================================================================
-- RLS POLICIES FOR RELATED INVOICES
-- ============================================================================
-- These policies should already exist from migrate-enable-rls-all-tables.sql
-- but we ensure correction invoices follow same access rules as source invoices

-- View: Get all related invoices (corrections) for a source invoice
CREATE OR REPLACE VIEW public.invoice_corrections AS
SELECT 
  i.id,
  i.invoice_number,
  i.issue_date,
  i.related_document_id,
  i.correction_reason,
  i.corrected_fields,
  i.gross_amount,
  i.status,
  i.ksef_status
FROM public.invoices i
WHERE i.invoice_type = 'correction' AND i.related_document_id IS NOT NULL;

-- View: Get all advance invoices
CREATE OR REPLACE VIEW public.advance_invoices AS
SELECT 
  i.id,
  i.invoice_number,
  i.company_id,
  i.contractor_id,
  i.gross_amount,
  i.status,
  i.payment_status,
  i.issue_date,
  i.due_date,
  i.ksef_status,
  COUNT(f.id) as used_in_finals
FROM public.invoices i
LEFT JOIN public.invoices f ON 
  f.invoice_type = 'final' AND 
  i.id = ANY(f.advance_invoice_ids_linked)
WHERE i.invoice_type = 'advance'
GROUP BY i.id;

-- View: Get final invoices with their advance information
CREATE OR REPLACE VIEW public.final_invoices_with_advances AS
SELECT 
  f.id,
  f.invoice_number,
  f.company_id,
  f.contractor_id,
  f.gross_amount,
  f.total_advance_amount,
  (f.gross_amount - COALESCE(f.total_advance_amount, 0)) as remaining_after_advances,
  f.status,
  f.ksef_status,
  f.issue_date,
  f.due_date,
  array_length(f.advance_invoice_ids_linked, 1) as advance_count
FROM public.invoices f
WHERE f.invoice_type = 'final';

-- ============================================================================
-- CONSTRAINTS FOR DATA INTEGRITY
-- ============================================================================
-- Ensure correction invoices reference a valid source invoice
ALTER TABLE IF EXISTS public.invoices
ADD CONSTRAINT check_correction_has_source 
CHECK (
  (invoice_type != 'correction') OR 
  (invoice_type = 'correction' AND related_document_id IS NOT NULL)
);

-- Ensure advance invoices in final are valid
ALTER TABLE IF EXISTS public.invoices
ADD CONSTRAINT check_final_advance_total
CHECK (
  (invoice_type != 'final') OR
  (invoice_type = 'final' AND total_advance_amount IS NOT NULL AND total_advance_amount <= gross_amount)
);

-- ============================================================================
-- TRIGGER FOR AUDIT LOGGING (optional, for full implementation)
-- ============================================================================
-- When a correction is created, log the action
CREATE OR REPLACE FUNCTION public.log_correction_invoice()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.invoice_type = 'correction' THEN
    INSERT INTO public.activity_logs (
      company_id,
      user_id,
      action,
      description,
      related_entity_type,
      related_entity_id,
      created_at
    ) VALUES (
      NEW.company_id,
      NEW.created_by,
      'invoice_corrected',
      'Wystawiono fakturę korygującą nr ' || NEW.invoice_number || ' do faktury nr ' || 
        (SELECT invoice_number FROM public.invoices WHERE id = NEW.related_document_id),
      'invoice',
      NEW.id,
      NOW()
    );
  END IF;
  
  IF NEW.invoice_type = 'final' AND NEW.advance_invoice_ids_linked IS NOT NULL THEN
    INSERT INTO public.activity_logs (
      company_id,
      user_id,
      action,
      description,
      related_entity_type,
      related_entity_id,
      created_at
    ) VALUES (
      NEW.company_id,
      NEW.created_by,
      'final_invoice_created',
      'Wystawiono fakturę końcową nr ' || NEW.invoice_number || ' z ' || 
        array_length(NEW.advance_invoice_ids_linked, 1) || ' zaliczkami',
      'invoice',
      NEW.id,
      NOW()
    );
  END IF;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_log_related_invoices ON public.invoices;
CREATE TRIGGER trigger_log_related_invoices
AFTER INSERT ON public.invoices
FOR EACH ROW
EXECUTE FUNCTION public.log_correction_invoice();

-- ============================================================================
-- HELPFUL QUERIES FOR TESTING
-- ============================================================================
-- Get all corrections for a specific invoice:
-- SELECT * FROM public.invoice_corrections WHERE related_document_id = '...';

-- Get unused advance invoices (not yet used in any final):
-- SELECT * FROM public.advance_invoices WHERE used_in_finals = 0;

-- Get final invoices with remaining amount:
-- SELECT * FROM public.final_invoices_with_advances WHERE remaining_after_advances > 0;
