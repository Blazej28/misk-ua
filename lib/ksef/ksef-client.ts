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
  
  // ============================================================================
  // MOCK IMPLEMENTATION
  // Replace this section with actual KSeF API calls
  // ============================================================================
  
  // Simulate API delay
  await new Promise(resolve => setTimeout(resolve, 1500))
  
  // Generate mock invoices based on current date
  const now = new Date()
  const mockInvoices: KsefInvoice[] = []
  
  // Only generate invoices sometimes (to simulate realistic sync)
  const shouldGenerateInvoices = Math.random() > 0.3
  
  if (shouldGenerateInvoices) {
    const invoiceCount = Math.floor(Math.random() * 5) + 1
    
    for (let i = 0; i < invoiceCount; i++) {
      const daysAgo = Math.floor(Math.random() * 30)
      const invoiceDate = new Date(now)
      invoiceDate.setDate(invoiceDate.getDate() - daysAgo)
      
      const netAmount = Math.round((Math.random() * 5000 + 100) * 100) / 100
      const vatRate = [0.23, 0.08, 0.05, 0][Math.floor(Math.random() * 4)]
      const vatAmount = Math.round(netAmount * vatRate * 100) / 100
      const grossAmount = netAmount + vatAmount
      
      const dueDate = new Date(invoiceDate)
      dueDate.setDate(dueDate.getDate() + [7, 14, 30][Math.floor(Math.random() * 3)])
      
      mockInvoices.push({
        ksefNumber: `1234567890-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(Math.random()).slice(2, 14)}`,
        invoiceNumber: `FV/${now.getFullYear()}/${String(Math.floor(Math.random() * 9999) + 1).padStart(4, '0')}`,
        issuerNip: `${Math.floor(Math.random() * 9000000000) + 1000000000}`,
        issuerName: [
          'ABC Sp. z o.o.',
          'XYZ S.A.',
          'Firma Handlowa Jan Kowalski',
          'TechCorp Polska',
          'Hurtownia Materiałów Budowlanych',
          'Biuro Rachunkowe Ekspert',
          'Auto-Serwis Nowak'
        ][Math.floor(Math.random() * 7)],
        recipientNip: config.nip.replace(/[-\s]/g, ''),
        recipientName: 'Firma użytkownika',
        issueDate: invoiceDate.toISOString().split('T')[0],
        saleDate: invoiceDate.toISOString().split('T')[0],
        dueDate: dueDate.toISOString().split('T')[0],
        netAmount,
        vatAmount,
        grossAmount,
        currency: 'PLN',
        invoiceType: 'VAT',
        receivedAt: new Date(invoiceDate.getTime() + Math.random() * 86400000).toISOString(),
        rawPayload: {
          _mock: true,
          generatedAt: now.toISOString()
        }
      })
    }
  }
  
  return {
    success: true,
    invoices: mockInvoices,
    totalCount: mockInvoices.length,
    hasMore: false // No pagination in mock
  }
  
  // ============================================================================
  // END MOCK IMPLEMENTATION
  // ============================================================================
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
  
  // In production, this would test the actual API connection
  // For now, simulate a successful connection test
  await new Promise(resolve => setTimeout(resolve, 500))
  
  // Randomly fail 10% of the time to simulate connection issues
  if (Math.random() < 0.1) {
    return { success: false, error: 'Nie można połączyć się z serwerem KSeF. Spróbuj ponownie później.' }
  }
  
  return { success: true }
}
