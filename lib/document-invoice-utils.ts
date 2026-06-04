import { Invoice, Document, DocumentType } from './types'

/**
 * Gets the display name for a document type
 */
export function getDocumentTypeLabel(type: DocumentType): string {
  const labels: Record<DocumentType, string> = {
    sales_invoice: 'Faktura sprzedażowa',
    cost_invoice: 'Faktura kosztowa',
    receipt: 'Paragon',
    zus_transfer: 'Przekaz ZUS',
    tax_transfer: 'Przekaz podatku',
    bank_statement: 'Wyciąg bankowy',
    contract: 'Umowa',
    payroll: 'Lista płac',
    unreadable: 'Dokument nieczytelny',
    non_accounting: 'Dokument pozaksięgowy',
    other: 'Inny dokument',
  }
  return labels[type] || type
}

/**
 * Checks if document is linked to an invoice
 */
export function isDocumentLinkedToInvoice(document: Document): boolean {
  return !!(document.related_invoice_id || document.document_type === 'sales_invoice')
}

/**
 * Gets the accounting status for display based on document and related invoice
 */
export function getDocumentAccountingStatus(
  document: Document,
  relatedInvoice?: Invoice
): string {
  if (relatedInvoice?.accounting_status) {
    return relatedInvoice.accounting_status
  }
  return 'not_booked'
}

/**
 * Filters documents by type for invoice processing
 */
export function filterInvoiceDocuments(documents: Document[]): Document[] {
  return documents.filter(d => 
    d.document_type === 'sales_invoice' || 
    d.document_type === 'cost_invoice' ||
    d.related_invoice_id
  )
}

/**
 * Groups documents by month for accounting period
 */
export function groupDocumentsByMonth(
  documents: Document[]
): Record<string, Document[]> {
  const grouped: Record<string, Document[]> = {}
  
  documents.forEach(doc => {
    const month = doc.month || new Date(doc.created_at).toISOString().substring(0, 7)
    if (!grouped[month]) {
      grouped[month] = []
    }
    grouped[month].push(doc)
  })
  
  return grouped
}

/**
 * Calculates statistics for documents linked to invoices
 */
export function calculateInvoiceDocumentStats(
  documents: Document[],
  invoices: Invoice[]
): {
  totalInvoiceDocuments: number
  approvedCount: number
  pendingCount: number
  totalAmount: number
} {
  const invoiceDocuments = filterInvoiceDocuments(documents)
  
  let approvedCount = 0
  let pendingCount = 0
  let totalAmount = 0
  
  invoiceDocuments.forEach(doc => {
    const relatedInvoice = invoices.find(i => i.id === doc.related_invoice_id)
    
    if (relatedInvoice) {
      totalAmount += relatedInvoice.gross_amount
      
      if (relatedInvoice.accounting_status === 'booked' || relatedInvoice.accounting_status === 'approved') {
        approvedCount++
      } else {
        pendingCount++
      }
    } else if (doc.document_type === 'sales_invoice') {
      pendingCount++
    }
  })
  
  return {
    totalInvoiceDocuments: invoiceDocuments.length,
    approvedCount,
    pendingCount,
    totalAmount,
  }
}

/**
 * Gets summary of documents for a specific month
 */
export function getMonthDocumentSummary(
  documents: Document[],
  invoices: Invoice[],
  month: string
) {
  const monthDocuments = documents.filter(d => d.month === month)
  const monthInvoiceDocuments = filterInvoiceDocuments(monthDocuments)
  
  const stats = {
    totalDocuments: monthDocuments.length,
    totalInvoices: monthInvoiceDocuments.length,
    approvedInvoices: 0,
    pendingInvoices: 0,
    totalAmount: 0,
  }
  
  monthInvoiceDocuments.forEach(doc => {
    const invoice = invoices.find(i => i.id === doc.related_invoice_id)
    if (invoice) {
      stats.totalAmount += invoice.gross_amount
      if (invoice.accounting_status === 'booked') {
        stats.approvedInvoices++
      } else {
        stats.pendingInvoices++
      }
    }
  })
  
  return stats
}
