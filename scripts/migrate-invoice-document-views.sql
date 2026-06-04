-- Add to existing migrate-invoice-document-linking.sql or create as separate file
-- These views provide easy access to invoice-related documents for reporting

-- View: Document with related invoice details (for display in Documents module)
CREATE OR REPLACE VIEW v_documents_with_invoices AS
SELECT 
  d.id as document_id,
  d.company_id,
  d.document_type,
  d.status as document_status,
  d.file_name,
  d.month,
  d.created_at,
  d.uploaded_by,
  d.related_invoice_id,
  CASE 
    WHEN d.related_invoice_id IS NOT NULL THEN 'linked'
    WHEN d.document_type = 'sales_invoice' THEN 'generated'
    ELSE 'standalone'
  END as linkage_type,
  -- Invoice details (if linked)
  i.id as invoice_id,
  i.invoice_number,
  i.invoice_type,
  i.status as invoice_status,
  i.accounting_status,
  i.issue_date,
  i.gross_amount,
  i.created_by as invoice_created_by
FROM documents d
LEFT JOIN invoices i ON d.related_invoice_id = i.id
ORDER BY d.created_at DESC;

-- View: Monthly summary of invoices with accounting status (for accountant)
CREATE OR REPLACE VIEW v_monthly_invoice_summary AS
SELECT 
  SUBSTRING(d.month, 1, 7) as month,
  d.company_id,
  COUNT(d.id) as total_documents,
  COUNT(CASE WHEN d.document_type = 'sales_invoice' THEN 1 END) as total_sales_invoices,
  COUNT(CASE WHEN i.accounting_status = 'booked' THEN 1 END) as booked_count,
  COUNT(CASE WHEN i.accounting_status = 'approved' THEN 1 END) as approved_count,
  COUNT(CASE WHEN i.accounting_status = 'needs_review' THEN 1 END) as review_count,
  COUNT(CASE WHEN i.accounting_status IS NULL OR i.accounting_status = 'not_booked' THEN 1 END) as not_booked_count,
  SUM(CASE WHEN d.document_type = 'sales_invoice' THEN i.gross_amount ELSE 0 END) as total_invoiced_amount,
  SUM(CASE WHEN i.accounting_status = 'booked' THEN i.gross_amount ELSE 0 END) as booked_amount
FROM documents d
LEFT JOIN invoices i ON d.related_invoice_id = i.id
WHERE d.document_type IN ('sales_invoice', 'cost_invoice')
GROUP BY SUBSTRING(d.month, 1, 7), d.company_id
ORDER BY month DESC;

-- View: Invoices missing documents (for quality check)
CREATE OR REPLACE VIEW v_invoices_without_documents AS
SELECT 
  i.id,
  i.company_id,
  i.invoice_number,
  i.invoice_type,
  i.status,
  i.accounting_status,
  i.issue_date,
  i.gross_amount,
  DATE_TRUNC('month', i.issue_date::timestamp) as month,
  i.created_at,
  'missing_document' as issue_type
FROM invoices i
LEFT JOIN documents d ON i.id = d.related_invoice_id AND d.document_type = 'sales_invoice'
WHERE i.status IN ('issued', 'sent', 'paid')
  AND i.invoice_type IN ('vat', 'non_vat')
  AND d.id IS NULL
ORDER BY i.issue_date DESC;

-- View: Accounting status mismatch check (invoice vs document)
CREATE OR REPLACE VIEW v_invoice_document_status_audit AS
SELECT 
  i.id as invoice_id,
  i.invoice_number,
  i.accounting_status as invoice_status,
  d.status as document_status,
  i.status as invoice_general_status,
  CASE 
    WHEN i.accounting_status != 'booked' AND d.status = 'approved' THEN 'status_mismatch'
    WHEN i.related_document_id IS NULL AND i.status = 'issued' THEN 'missing_document'
    ELSE 'ok'
  END as audit_status,
  i.updated_at as invoice_updated_at,
  d.updated_at as document_updated_at,
  CASE WHEN i.updated_at > d.updated_at THEN 'invoice_newer' 
       WHEN d.updated_at > i.updated_at THEN 'document_newer'
       ELSE 'same_time' 
  END as update_order
FROM invoices i
LEFT JOIN documents d ON i.related_document_id = d.id
WHERE i.invoice_type IN ('vat', 'non_vat')
ORDER BY i.updated_at DESC;
