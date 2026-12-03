/**
 * AI Invoice Creator
 * Handles invoice creation from WhatsApp messages
 */

import type { Invoice, InvoiceItem, Contractor, Company } from '@/lib/types'

export interface ExtractedInvoiceData {
  contractorName?: string
  contractorNip?: string
  contractorEmail?: string
  contractorPhone?: string
  description?: string
  netAmount?: number
  grossAmount?: number
  vatRate?: number
  vatAmount?: number
  currency: string
  paymentTermsDays?: number
  paymentMethod?: string
  saleDate?: string
  notes?: string
  confidence: number
}

/**
 * Patterns for extracting invoice-related data from messages
 */
const INVOICE_PATTERNS = {
  nip: /NIP[:\s]*([0-9\-\s]+)/gi,
  amount: /(?:zł|pln|z[Ł])\s*(\d+[\s.,]\d{0,2})/gi,
  company: /(?:for|dla|kontrahent|firma|sp\. z o\.o\.|sp\.zo\.o\.|sp\.z\.o\.o|sp z o\.o|Sp\. z o\.o|Sp\.zo\.o|Sp\.z\.o\.o|Sp z o\.o)[:\s]+([^,.\n]+)/gi,
  termDays: /(?:termin|płatność|payment)[:\s]*(\d+)\s*(?:dni|days)/gi,
  service: /(?:za|for)[:\s]+([^,.\n]+?)(?:,|płatność|termin|termin|$)/gi,
  email: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
  phone: /(?:\+48|0)?[\s\-]?(?:\d{3}[\s\-]?){2}\d{3}/g,
}

/**
 * Detect invoice creation intent from message
 */
export function detectInvoiceCreationIntent(message: string): {
  isInvoiceIntent: boolean
  confidence: number
} {
  const lowerMessage = message.toLowerCase()
  
  const invoiceKeywords = [
    'faktura', 'invoice', 'wystawić', 'wystawić', 'przygotować',
    'bill', 'billing', 'rachunek', 'kwota', 'amount', 'netto',
    'brutto', 'vat', 'płatność', 'termin', 'termin płatności'
  ]
  
  const keywordMatches = invoiceKeywords.filter(kw => 
    lowerMessage.includes(kw)
  ).length
  
  // If message has 2+ keywords, it's likely an invoice intent
  const isInvoiceIntent = keywordMatches >= 2
  const confidence = Math.min(100, keywordMatches * 25)
  
  return { isInvoiceIntent, confidence }
}

/**
 * Extract invoice data from message
 */
export function extractInvoiceData(message: string): ExtractedInvoiceData {
  const data: ExtractedInvoiceData = {
    currency: 'PLN',
    confidence: 0,
  }
  
  let matchCount = 0
  
  // Extract NIP
  const nipMatch = INVOICE_PATTERNS.nip.exec(message)
  if (nipMatch) {
    data.contractorNip = nipMatch[1].replace(/[\s\-]/g, '')
    matchCount++
  }
  
  // Extract amount
  const amountMatches = [...message.matchAll(INVOICE_PATTERNS.amount)]
  if (amountMatches.length > 0) {
    const lastAmount = amountMatches[amountMatches.length - 1]
    const amountStr = lastAmount[1].replace(/\s/g, '').replace(',', '.')
    const amount = parseFloat(amountStr)
    
    // Determine if it's net or gross based on context
    const messageBeforeAmount = message.substring(0, lastAmount.index)
    if (messageBeforeAmount.toLowerCase().includes('netto')) {
      data.netAmount = amount
    } else if (messageBeforeAmount.toLowerCase().includes('brutto')) {
      data.grossAmount = amount
    } else {
      // Default to net if not specified
      data.netAmount = amount
    }
    
    matchCount++
  }
  
  // Extract VAT rate
  if (message.includes('23') || message.includes('23%')) {
    data.vatRate = 23
  } else if (message.includes('8') || message.includes('8%')) {
    data.vatRate = 8
  } else if (message.includes('5') || message.includes('5%')) {
    data.vatRate = 5
  } else if (message.includes('0') || message.includes('0%') || message.includes('zwolniony')) {
    data.vatRate = 0
  }
  
  if (data.vatRate !== undefined) {
    matchCount++
  }
  
  // Extract payment terms
  const termMatch = INVOICE_PATTERNS.termDays.exec(message)
  if (termMatch) {
    data.paymentTermsDays = parseInt(termMatch[1])
    matchCount++
  }
  
  // Extract service description
  const serviceMatch = INVOICE_PATTERNS.service.exec(message)
  if (serviceMatch) {
    data.description = serviceMatch[1].trim()
    matchCount++
  }
  
  // Extract company/contractor name
  const companyMatch = INVOICE_PATTERNS.company.exec(message)
  if (companyMatch) {
    data.contractorName = companyMatch[1].trim()
    matchCount++
  }
  
  // Extract email
  const emailMatch = INVOICE_PATTERNS.email.exec(message)
  if (emailMatch) {
    data.contractorEmail = emailMatch[0]
    matchCount++
  }
  
  // Extract phone
  const phoneMatch = INVOICE_PATTERNS.phone.exec(message)
  if (phoneMatch) {
    data.contractorPhone = phoneMatch[0]
    matchCount++
  }
  
  // Calculate confidence based on extracted fields
  // Required fields: description/service, amount, VAT rate
  const requiredFieldsCount = (data.description ? 1 : 0) + 
                              (data.netAmount || data.grossAmount ? 1 : 0) +
                              (data.vatRate !== undefined ? 1 : 0)
  
  const optionalFieldsCount = (data.contractorName ? 1 : 0) +
                              (data.contractorNip ? 1 : 0) +
                              (data.paymentTermsDays ? 1 : 0)
  
  data.confidence = (requiredFieldsCount / 3) * 60 + (optionalFieldsCount / 4) * 40
  
  return data
}

/**
 * Create draft invoice from extracted data
 */
export function createDraftInvoiceFromExtraction(
  extraction: ExtractedInvoiceData,
  companyId: string,
  createdBy: string,
  contractor?: Contractor
): Omit<Invoice, 'id' | 'created_at' | 'updated_at' | 'created_by'> {
  const now = new Date()
  const issue_date = now.toISOString().split('T')[0]
  const sale_date = extraction.saleDate || issue_date
  
  // Calculate due date based on payment terms
  const due_date = new Date(now)
  due_date.setDate(due_date.getDate() + (extraction.paymentTermsDays || 14))
  
  // Calculate amounts
  let net_amount = extraction.netAmount || 0
  let vat_rate = extraction.vatRate || 23
  let vat_amount = 0
  let gross_amount = extraction.grossAmount || 0
  
  // If we have gross but not net, calculate net
  if (gross_amount > 0 && net_amount === 0) {
    const vatFactor = 1 + (vat_rate / 100)
    net_amount = gross_amount / vatFactor
    vat_amount = gross_amount - net_amount
  } else {
    vat_amount = net_amount * (vat_rate / 100)
    gross_amount = net_amount + vat_amount
  }
  
  const items: InvoiceItem[] = extraction.description
    ? [{
        id: 'draft-item-1',
        name: extraction.description,
        description: extraction.notes || '',
        quantity: 1,
        unit: 'szt.',
        net_price: net_amount,
        vat_rate,
        net_amount,
        vat_amount,
        gross_amount,
      }]
    : []
  
  return {
    company_id: companyId,
    contractor_id: contractor?.id || '',
    invoice_number: '', // Will be generated when issued
    description: extraction.description || 'Invoice from WhatsApp',
    invoice_type: 'vat',
    status: 'draft',
    issue_date,
    sale_date,
    due_date: due_date.toISOString().split('T')[0],
    net_amount,
    vat_amount,
    gross_amount,
    currency: extraction.currency,
    payment_status: 'unpaid',
    accounting_status: 'not_booked',
    ksef_status: 'not_sent',
    payment_method: (extraction.paymentMethod || 'transfer') as Invoice['payment_method'],
    items,
    // Bez „Uwag”: pole idzie do stopki w KSeF i na PDF dla nabywcy (pewność odczytu jest w odpowiedzi API)
    source: 'whatsapp',
    related_whatsapp_message_id: '', // Will be set by caller
  }
}

/**
 * Validate invoice draft has minimum required data
 */
export function validateInvoiceDraft(invoice: Partial<Invoice>): {
  isValid: boolean
  errors: string[]
} {
  const errors: string[] = []
  
  if (!invoice.contractor_id) {
    errors.push('Contractor is required')
  }
  
  if (!invoice.items || invoice.items.length === 0) {
    errors.push('At least one invoice item is required')
  }
  
  if (!invoice.description) {
    errors.push('Description is required')
  }
  
  if (!invoice.gross_amount || invoice.gross_amount <= 0) {
    errors.push('Gross amount must be greater than 0')
  }
  
  if (!invoice.issue_date) {
    errors.push('Issue date is required')
  }
  
  if (!invoice.due_date) {
    errors.push('Due date is required')
  }
  
  return {
    isValid: errors.length === 0,
    errors,
  }
}

/**
 * Format extracted data for WhatsApp summary message
 */
export function formatInvoiceSummaryForWhatsApp(
  extraction: ExtractedInvoiceData,
  contractor?: Contractor,
  company?: Company
): string {
  let summary = '📋 Przygotowałem projekt faktury:\n\n'
  
  if (contractor) {
    summary += `👤 Kontrahent: ${contractor.name}\n`
    if (contractor.nip) summary += `📌 NIP: ${contractor.nip}\n`
  }
  
  if (extraction.description) {
    summary += `📝 Usługa: ${extraction.description}\n`
  }
  
  if (extraction.netAmount) {
    summary += `💰 Kwota netto: ${extraction.netAmount.toFixed(2)} zł\n`
  }
  
  if (extraction.grossAmount) {
    summary += `💰 Kwota brutto: ${extraction.grossAmount.toFixed(2)} zł\n`
  }
  
  if (extraction.vatRate !== undefined) {
    summary += `📊 VAT: ${extraction.vatRate}%\n`
  }
  
  if (extraction.paymentTermsDays) {
    summary += `📅 Termin płatności: ${extraction.paymentTermsDays} dni\n`
  }
  
  summary += `\n✅ Zatwierdź i wyślij\n❌ Edytuj dane\n🚫 Odrzuć`
  
  if (extraction.confidence < 70) {
    summary += `\n\n⚠️ Zaufanie: ${extraction.confidence.toFixed(0)}% (możliwe błędy)`
  }
  
  return summary
}
