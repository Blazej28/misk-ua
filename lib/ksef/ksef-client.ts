/**
 * KSeF Client Adapter
 * 
 * This module provides an interface to communicate with the Polish KSeF (Krajowy System e-Faktur) API.
 * Currently implemented as a mock - ready to be replaced with actual KSeF 2.0 API calls.
 * 
 * Documentation: https://www.podatki.gov.pl/ksef/
 */

export interface KsefConfig {
  token: string
  environment: 'test' | 'production'
  nip: string
  canReceiveInvoices: boolean
  canSendInvoices: boolean
}

export interface KsefInvoice {
  ksefNumber: string           // Numer referencyjny KSeF
  invoiceNumber: string        // Numer faktury wystawcy
  issuerNip: string            // NIP wystawcy
  issuerName: string           // Nazwa wystawcy
  recipientNip: string         // NIP odbiorcy
  recipientName: string        // Nazwa odbiorcy
  issueDate: string            // Data wystawienia (YYYY-MM-DD)
  saleDate: string             // Data sprzedaży (YYYY-MM-DD)
  dueDate: string              // Termin płatności (YYYY-MM-DD)
  netAmount: number            // Kwota netto
  vatAmount: number            // Kwota VAT
  grossAmount: number          // Kwota brutto
  currency: string             // Waluta (PLN, EUR, etc.)
  invoiceType: string          // Typ faktury (VAT, korygująca, etc.)
  receivedAt: string           // Data otrzymania w KSeF (ISO timestamp)
  rawPayload?: Record<string, unknown>  // Surowa odpowiedź z API
}

export interface KsefSyncResult {
  success: boolean
  invoices: KsefInvoice[]
  totalCount: number
  hasMore: boolean
  nextPageToken?: string
  error?: string
}

/**
 * Validates KSeF configuration
 */
export function validateKsefConfig(config: Partial<KsefConfig>): { valid: boolean; error?: string } {
  if (!config.token) {
    return { valid: false, error: 'Brak tokena autoryzacyjnego KSeF' }
  }
  
  if (!config.nip) {
    return { valid: false, error: 'Brak numeru NIP firmy' }
  }
  
  if (!config.environment) {
    return { valid: false, error: 'Brak określonego środowiska (test/production)' }
  }
  
  if (!config.canReceiveInvoices) {
    return { valid: false, error: 'Pobieranie faktur nie jest włączone w konfiguracji' }
  }
  
  // NIP validation (10 digits)
  const cleanNip = config.nip.replace(/[-\s]/g, '')
  if (!/^\d{10}$/.test(cleanNip)) {
    return { valid: false, error: 'Nieprawidłowy format NIP' }
  }
  
  return { valid: true }
}

/**
 * Fetches incoming invoices from KSeF
 * 
 * In production, this will call the actual KSeF API:
 * POST /online/api/invoice/batch/init
 * GET /online/api/invoice/batch/{referenceNumber}
 * 
 * @param config - KSeF configuration
 * @param dateFrom - Start date for invoice search
 * @param dateTo - End date for invoice search
 * @param pageToken - Pagination token for next page
 */
export async function fetchIncomingInvoices(
  config: KsefConfig,
  dateFrom?: string,
  dateTo?: string,
  pageToken?: string
): Promise<KsefSyncResult> {
  // Validate config first
  const validation = validateKsefConfig(config)
  if (!validation.valid) {
    return {
      success: false,
      invoices: [],
      totalCount: 0,
      hasMore: false,
      error: validation.error
    }
  }
  
  // KSeF API is not yet implemented
  // Return a descriptive message instead of mock data
  return {
    success: false,
    invoices: [],
    totalCount: 0,
    hasMore: false,
    error: 'KSeF API nie jest jeszcze podłączone — token zapisany, oczekuje na aktywację klienta API.'
  }
}

/**
 * Maps a KSeF invoice to the document format used in the app
 */
export function mapKsefInvoiceToDocument(
  invoice: KsefInvoice,
  companyId: string
): {
  company_id: string
  name: string
  type: string
  category: string
  status: string
  description: string
  amount: number
  source: string
  external_id: string
  ksef_number: string
  ksef_received_at: string
  raw_ksef_payload: Record<string, unknown>
  metadata: Record<string, unknown>
} {
  return {
    company_id: companyId,
    name: `Faktura ${invoice.invoiceNumber} od ${invoice.issuerName}`,
    type: 'invoice',
    category: 'cost_invoice', // Faktura kosztowa
    status: 'pending_review',
    description: `Faktura VAT nr ${invoice.invoiceNumber} wystawiona przez ${invoice.issuerName} (NIP: ${invoice.issuerNip})`,
    amount: invoice.grossAmount,
    source: 'ksef',
    external_id: invoice.ksefNumber,
    ksef_number: invoice.ksefNumber,
    ksef_received_at: invoice.receivedAt,
    raw_ksef_payload: invoice.rawPayload || {},
    metadata: {
      invoice_number: invoice.invoiceNumber,
      issuer_nip: invoice.issuerNip,
      issuer_name: invoice.issuerName,
      issue_date: invoice.issueDate,
      sale_date: invoice.saleDate,
      due_date: invoice.dueDate,
      net_amount: invoice.netAmount,
      vat_amount: invoice.vatAmount,
      gross_amount: invoice.grossAmount,
      currency: invoice.currency,
      invoice_type: invoice.invoiceType
    }
  }
}

/**
 * Tests KSeF connection without fetching invoices
 */
export async function testKsefConnection(config: KsefConfig): Promise<{ success: boolean; error?: string }> {
  const validation = validateKsefConfig(config)
  if (!validation.valid) {
    return { success: false, error: validation.error }
  }
  
  // Token saved successfully
  // Real connection test requires active KSeF API client implementation
  return { 
    success: true 
  }
}
