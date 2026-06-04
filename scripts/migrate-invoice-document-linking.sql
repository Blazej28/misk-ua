-- Add Invoice-Document linking columns
-- This migration adds support for linking Invoice to Document without duplicating data

-- Add related_document_id to invoices table
ALTER TABLE invoices
ADD COLUMN IF NOT EXISTS related_document_id UUID REFERENCES documents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_related_document_id 
ON invoices(related_document_id);

-- Add related_invoice_id to documents table  
ALTER TABLE documents
ADD COLUMN IF NOT EXISTS related_invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_documents_related_invoice_id
ON documents(related_invoice_id);

-- Create view for sales invoices with their documents
CREATE OR REPLACE VIEW v_sales_invoices_with_documents AS
SELECT 
  i.id,
  i.company_id,
  i.invoice_number,
  i.status,
  i.accounting_status,
  i.issue_date,
  i.gross_amount,
  d.id as document_id,
  d.status as document_status,
  d.month,
  i.related_document_id,
  d.related_invoice_id
FROM invoices i
LEFT JOIN documents d ON i.related_document_id = d.id
WHERE i.invoice_type = 'vat' OR i.invoice_type = 'non_vat'
ORDER BY i.issue_date DESC;

-- Trigger to auto-create sales_invoice document when invoice is issued
CREATE OR REPLACE FUNCTION create_sales_invoice_document()
RETURNS TRIGGER AS $$
BEGIN
  -- Create document when invoice transitions to 'issued' status
  IF NEW.status = 'issued' AND (OLD.status IS NULL OR OLD.status != 'issued') THEN
    INSERT INTO documents (
      company_id,
      document_type,
      status,
      file_url,
      file_name,
      month,
      related_invoice_id,
      ai_invoice_number,
      ai_issue_date,
      ai_sale_date,
      ai_net_amount,
      ai_vat_amount,
      ai_gross_amount,
      ai_currency,
      uploaded_by,
      created_at,
      updated_at
    ) VALUES (
      NEW.company_id,
      'sales_invoice'::document_type,
      'pending'::document_status,
      COALESCE(NEW.pdf_url, ''),
      NEW.invoice_number || '.pdf',
      DATE_TRUNC('month', NEW.issue_date::timestamp)::text,
      NEW.id,
      NEW.invoice_number,
      NEW.issue_date,
      NEW.sale_date,
      NEW.net_amount,
      NEW.vat_amount,
      NEW.gross_amount,
      NEW.currency,
      NEW.created_by,
      NOW(),
      NOW()
    )
    ON CONFLICT DO NOTHING;
    
    -- Update invoice with document reference if created
    UPDATE invoices
    SET related_document_id = (
      SELECT id FROM documents 
      WHERE related_invoice_id = NEW.id AND document_type = 'sales_invoice'
      LIMIT 1
    )
    WHERE id = NEW.id AND related_document_id IS NULL;
  END IF;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Drop existing trigger if exists
DROP TRIGGER IF NOT EXISTS trg_create_sales_invoice_document ON invoices;

-- Create trigger
CREATE TRIGGER trg_create_sales_invoice_document
AFTER INSERT OR UPDATE ON invoices
FOR EACH ROW
EXECUTE FUNCTION create_sales_invoice_document();

-- Trigger to sync accounting_status between Invoice and Document
CREATE OR REPLACE FUNCTION sync_invoice_accounting_status()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.accounting_status IS DISTINCT FROM OLD.accounting_status THEN
    UPDATE documents
    SET updated_at = NOW()
    WHERE related_invoice_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF NOT EXISTS trg_sync_invoice_accounting_status ON invoices;

CREATE TRIGGER trg_sync_invoice_accounting_status
AFTER UPDATE ON invoices
FOR EACH ROW
EXECUTE FUNCTION sync_invoice_accounting_status();

-- RLS Policies
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;

-- Users can see documents for their companies
CREATE POLICY documents_company_access ON documents
  FOR SELECT
  USING (
    company_id IN (
      SELECT company_id FROM company_users WHERE user_id = auth.uid()
    )
  );

-- Support querying by related invoice
CREATE POLICY documents_invoice_access ON documents
  FOR SELECT
  USING (
    related_invoice_id IS NOT NULL AND
    (SELECT company_id FROM invoices WHERE id = related_invoice_id) IN (
      SELECT company_id FROM company_users WHERE user_id = auth.uid()
    )
  );

-- Audit log for document updates
CREATE TABLE IF NOT EXISTS document_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  old_values JSONB,
  new_values JSONB,
  changed_by UUID,
  changed_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_audit_document_id ON document_audit_log(document_id);
CREATE INDEX IF NOT EXISTS idx_document_audit_changed_at ON document_audit_log(changed_at);
