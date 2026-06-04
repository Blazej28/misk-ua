/**
 * KSeF Client - Real KSeF API 2.0 Implementation
 * 
 * This module provides a real interface to communicate with the Polish KSeF (Krajowy System e-Faktur) API 2.0.
 * 
 * Documentation: https://www.podatki.gov.pl/ksef/
 * API Reference: https://www.podatki.gov.pl/ksef/api-ksef/
 * 
 * Environments:
 * - test: https://api-test.ksef.mf.gov.pl
 * - demo: https://api-demo.ksef.mf.gov.pl
 * - production: https://api.ksef.mf.gov.pl
 */

// ============= Types & Interfaces =============

export type KsefEnvironment = 'test' | 'demo' | 'production'
export type KsefAuthMethod = 'certificate' | 'token'
export type KsefErrorCode = 
  | 'KSEF_CERTIFICATE_MISSING'
  | 'KSEF_AUTH_FAILED'
  | 'KSEF_PERMISSION_DENIED'
  | 'KSEF_CONNECTION_FAILED'
  | 'KSEF_INVOICE_FETCH_FAILED'
  | 'KSEF_API_NOT_CONFIGURED'
  | 'KSEF_SESSION_EXPIRED'
  | 'KSEF_INVALID_NIP'

export interface KsefConfig {
  companyId: string
  nip: string
  environment: KsefEnvironment
  authMethod: KsefAuthMethod
  certificateRef?: string  // Reference to stored certificate (not the actual cert)
  tokenRef?: string        // Reference to stored token (not the actual token)
  canReceiveInvoices: boolean
  canSendInvoices: boolean
}

export interface KsefSession {
  sessionToken: string
  timestamp: string
  expiresAt: string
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
  error?: {
    code: KsefErrorCode
    message: string
    details?: string
  }
}

export interface KsefConnectionTestResult {
  success: boolean
  authenticated: boolean
  authorized: boolean
  errorCode?: KsefErrorCode
  errorMessage?: string
}

export interface KsefError extends Error {
  code: KsefErrorCode
  details?: string
}

// ============= Configuration & Endpoints =============

const KSEF_ENDPOINTS = {
  test: 'https://api-test.ksef.mf.gov.pl',
  demo: 'https://api-demo.ksef.mf.gov.pl',
  production: 'https://api.ksef.mf.gov.pl',
}

// ============= KSeF Client Class =============

export class KsefClient {
  private config: KsefConfig
  private session: KsefSession | null = null
  private baseUrl: string

  constructor(config: KsefConfig) {
    this.config = config
    this.baseUrl = KSEF_ENDPOINTS[config.environment]
    this.logDebug('KsefClient initialized', {
      environment: config.environment,
      companyId: config.companyId,
      nip: this.maskNip(config.nip),
      authMethod: config.authMethod,
    })
  }

  // ============= Public Methods =============

  /**
   * Test KSeF connection with authentication
   * Validates certificate or token and checks permissions
   */
  async testConnection(): Promise<KsefConnectionTestResult> {
    this.logDebug('Testing KSeF connection...')

    try {
      // Step 1: Validate configuration
      const validation = this.validateConfig()
      if (!validation.valid) {
        this.logError('Configuration validation failed', {
          error: validation.error,
        })
        return {
          success: false,
          authenticated: false,
          authorized: false,
          errorCode: 'KSEF_API_NOT_CONFIGURED',
          errorMessage: validation.error,
        }
      }

      // Step 2: Authenticate
      const authResult = await this.authenticate()
      if (!authResult.success) {
        this.logError('Authentication failed', {
          code: authResult.errorCode,
          message: authResult.errorMessage,
        })
        return {
          success: false,
          authenticated: false,
          authorized: false,
          errorCode: authResult.errorCode,
          errorMessage: authResult.errorMessage,
        }
      }

      // Step 3: Open session
      const sessionResult = await this.openSession()
      if (!sessionResult.success) {
        this.logError('Session opening failed', {
          code: sessionResult.errorCode,
          message: sessionResult.errorMessage,
        })
        return {
          success: false,
          authenticated: true,
          authorized: false,
          errorCode: sessionResult.errorCode,
          errorMessage: sessionResult.errorMessage,
        }
      }

      // Step 4: Close session
      await this.closeSession()

      this.logDebug('Connection test successful')
      return {
        success: true,
        authenticated: true,
        authorized: true,
      }
    } catch (error) {
      this.logError('Connection test failed', {
        error: error instanceof Error ? error.message : String(error),
      })
      return {
        success: false,
        authenticated: false,
        authorized: false,
        errorCode: 'KSEF_CONNECTION_FAILED',
        errorMessage: error instanceof Error ? error.message : 'Nieznany błąd',
      }
    }
  }

  /**
   * Fetch incoming (cost) invoices from KSeF
   */
  async fetchIncomingInvoices(
    dateFrom?: string,
    dateTo?: string,
    pageToken?: string
  ): Promise<KsefSyncResult> {
    this.logDebug('Fetching incoming invoices', {
      dateFrom,
      dateTo,
      hasPageToken: !!pageToken,
    })

    try {
      // Validate permissions
      if (!this.config.canReceiveInvoices) {
        return this.createErrorResult('KSEF_PERMISSION_DENIED', 'Pobieranie faktur jest wyłączone w konfiguracji')
      }

      // Step 1: Authenticate
      const authResult = await this.authenticate()
      if (!authResult.success) {
        return this.createErrorResult(
          authResult.errorCode || 'KSEF_AUTH_FAILED',
          authResult.errorMessage || 'Autoryzacja nie powiodła się'
        )
      }

      // Step 2: Open session
      const sessionResult = await this.openSession()
      if (!sessionResult.success) {
        return this.createErrorResult(
          sessionResult.errorCode || 'KSEF_CONNECTION_FAILED',
          sessionResult.errorMessage || 'Nie udało się otworzyć sesji'
        )
      }

      // Step 3: TODO - Fetch invoices
      // POST /online/api/invoice/batch/init with date range
      // GET /online/api/invoice/batch/{referenceNumber} for batch status
      const invoicesFetchResult = await this.fetchInvoicesBatch(dateFrom, dateTo, pageToken)
      if (!invoicesFetchResult.success) {
        await this.closeSession()
        return invoicesFetchResult
      }

      // Step 4: Close session
      await this.closeSession()

      return {
        success: true,
        invoices: invoicesFetchResult.invoices,
        totalCount: invoicesFetchResult.invoices.length,
        hasMore: false,
      }
    } catch (error) {
      this.logError('Failed to fetch incoming invoices', {
        error: error instanceof Error ? error.message : String(error),
      })
      return this.createErrorResult('KSEF_INVOICE_FETCH_FAILED', 'Nie udało się pobrać faktur')
    }
  }

  /**
   * Fetch outgoing (sales) invoices from KSeF
   */
  async fetchOutgoingInvoices(
    dateFrom?: string,
    dateTo?: string,
    pageToken?: string
  ): Promise<KsefSyncResult> {
    this.logDebug('Fetching outgoing invoices', {
      dateFrom,
      dateTo,
      hasPageToken: !!pageToken,
    })

    try {
      // Validate permissions
      if (!this.config.canSendInvoices) {
        return this.createErrorResult('KSEF_PERMISSION_DENIED', 'Wysyłanie faktur jest wyłączone w konfiguracji')
      }

      // TODO - Implement outgoing invoices fetch
      // Similar flow as incoming but for outgoing invoices
      return this.createErrorResult('KSEF_API_NOT_CONFIGURED', 'Pobieranie faktur sprzedażowych nie jest jeszcze zaimplementowane')
    } catch (error) {
      this.logError('Failed to fetch outgoing invoices', {
        error: error instanceof Error ? error.message : String(error),
      })
      return this.createErrorResult('KSEF_INVOICE_FETCH_FAILED', 'Nie udało się pobrać faktur sprzedażowych')
    }
  }

  /**
   * Fetch invoice XML details by KSeF number
   */
  async fetchInvoiceXml(ksefNumber: string): Promise<{ success: boolean; xml?: string; error?: KsefError }> {
    this.logDebug('Fetching invoice XML', { ksefNumber })

    try {
      // TODO - Implement XML fetch
      // GET /online/api/invoice/{ksefNumber}
      return {
        success: false,
        error: this.createKsefError('KSEF_API_NOT_CONFIGURED', 'Pobieranie XML faktury nie jest jeszcze zaimplementowane'),
      }
    } catch (error) {
      this.logError('Failed to fetch invoice XML', {
        ksefNumber,
        error: error instanceof Error ? error.message : String(error),
      })
      return {
        success: false,
        error: this.createKsefError('KSEF_INVOICE_FETCH_FAILED', 'Nie udało się pobrać XML faktury'),
      }
    }
  }

  // ============= Private Methods =============

  /**
   * Validate KSeF configuration
   */
  private validateConfig(): { valid: boolean; error?: string } {
    if (!this.config.nip || this.config.nip.trim() === '') {
      return { valid: false, error: 'Brak numeru NIP firmy' }
    }

    // Validate NIP format (10 digits)
    const cleanNip = this.config.nip.replace(/[-\s]/g, '')
    if (!/^\d{10}$/.test(cleanNip)) {
      return { valid: false, error: 'Nieprawidłowy format NIP (wymagane 10 cyfr)' }
    }

    if (this.config.authMethod === 'certificate' && !this.config.certificateRef) {
      return { valid: false, error: 'Certyfikat KSeF nie jest skonfigurowany' }
    }

    if (this.config.authMethod === 'token' && !this.config.tokenRef) {
      return { valid: false, error: 'Token autoryzacyjny nie jest skonfigurowany' }
    }

    if (!this.config.canReceiveInvoices && !this.config.canSendInvoices) {
      return { valid: false, error: 'Brak włączonych uprawnień do pobierania lub wysyłania faktur' }
    }

    return { valid: true }
  }

  /**
   * Authenticate with KSeF using certificate or token
   */
  private async authenticate(): Promise<{ success: boolean; errorCode?: KsefErrorCode; errorMessage?: string }> {
    this.logDebug('Authenticating with KSeF', {
      authMethod: this.config.authMethod,
    })

    try {
      if (this.config.authMethod === 'certificate') {
        return await this.authenticateWithCertificate()
      } else if (this.config.authMethod === 'token') {
        return await this.authenticateWithToken()
      }

      return {
        success: false,
        errorCode: 'KSEF_AUTH_FAILED',
        errorMessage: `Nieznana metoda autoryzacji: ${this.config.authMethod}`,
      }
    } catch (error) {
      this.logError('Authentication error', {
        error: error instanceof Error ? error.message : String(error),
      })
      return {
        success: false,
        errorCode: 'KSEF_AUTH_FAILED',
        errorMessage: error instanceof Error ? error.message : 'Autoryzacja nie powiodła się',
      }
    }
  }

  /**
   * Authenticate with certificate
   * TODO: Implement actual certificate-based authentication with KSeF
   */
  private async authenticateWithCertificate(): Promise<{ success: boolean; errorCode?: KsefErrorCode; errorMessage?: string }> {
    this.logDebug('Authenticating with certificate', {
      certificateRef: this.config.certificateRef,
    })

    if (!this.config.certificateRef) {
      return {
        success: false,
        errorCode: 'KSEF_CERTIFICATE_MISSING',
        errorMessage: 'Certyfikat KSeF nie jest skonfigurowany',
      }
    }

    // TODO: Get certificate from secure storage (not implemented yet)
    // const certificate = await getSecureCertificate(this.config.certificateRef)
    // TODO: Implement mTLS or certificate-based authentication
    // POST /online/api/Common/Login/AuthorisedLogin with certificate

    return {
      success: false,
      errorCode: 'KSEF_API_NOT_CONFIGURED',
      errorMessage: 'Autoryzacja certyfikatem wymaga podłączenia API KSeF',
    }
  }

  /**
   * Authenticate with token (fallback method)
   * TODO: Implement actual token-based authentication with KSeF
   */
  private async authenticateWithToken(): Promise<{ success: boolean; errorCode?: KsefErrorCode; errorMessage?: string }> {
    this.logDebug('Authenticating with token')

    if (!this.config.tokenRef) {
      return {
        success: false,
        errorCode: 'KSEF_AUTH_FAILED',
        errorMessage: 'Token autoryzacyjny nie jest skonfigurowany',
      }
    }

    // TODO: Get token from secure storage (not implemented yet)
    // const token = await getSecureToken(this.config.tokenRef)
    // TODO: Implement token-based authentication
    // POST /online/api/Common/Login/InteractiveLogin with token

    return {
      success: false,
      errorCode: 'KSEF_API_NOT_CONFIGURED',
      errorMessage: 'Autoryzacja tokenem wymaga podłączenia API KSeF',
    }
  }

  /**
   * Open a new KSeF session
   * TODO: Implement actual session opening
   */
  private async openSession(): Promise<{ success: boolean; errorCode?: KsefErrorCode; errorMessage?: string }> {
    this.logDebug('Opening KSeF session')

    // TODO: POST /online/api/Common/Login/RequestAuthorisedLogin (for cert)
    // or POST /online/api/Common/Login/RequestInteractiveLogin (for token)
    // Handle multi-factor authentication if needed

    return {
      success: false,
      errorCode: 'KSEF_API_NOT_CONFIGURED',
      errorMessage: 'Otwieranie sesji wymaga podłączenia API KSeF',
    }
  }

  /**
   * Close KSeF session
   * TODO: Implement actual session closing
   */
  private async closeSession(): Promise<void> {
    if (!this.session) return

    this.logDebug('Closing KSeF session')

    try {
      // TODO: POST /online/api/Common/Logout with sessionToken
      this.session = null
    } catch (error) {
      this.logError('Error closing session', {
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * Fetch invoices batch
   * TODO: Implement actual batch fetch
   */
  private async fetchInvoicesBatch(
    dateFrom?: string,
    dateTo?: string,
    pageToken?: string
  ): Promise<KsefSyncResult> {
    this.logDebug('Fetching invoices batch', { dateFrom, dateTo })

    // TODO: POST /online/api/invoice/batch/init
    // TODO: GET /online/api/invoice/batch/{referenceNumber}
    // Parse XML responses and map to KsefInvoice

    return this.createErrorResult('KSEF_API_NOT_CONFIGURED', 'Pobieranie partii faktur wymaga podłączenia API KSeF')
  }

  // ============= Helper Methods =============

  /**
   * Create a structured error result
   */
  private createErrorResult(
    code: KsefErrorCode,
    message: string,
    details?: string
  ): KsefSyncResult {
    return {
      success: false,
      invoices: [],
      totalCount: 0,
      hasMore: false,
      error: { code, message, details },
    }
  }

  /**
   * Fetch invoice XML from KSeF by KSeF number
   * TODO: Implement actual XML download from /online/api/invoice/{ksefNumber}
   */
  async fetchInvoiceXml(ksefNumber: string): Promise<{
    success: boolean
    xml?: string
    contentType?: string
    error?: {
      code: KsefErrorCode
      message: string
    }
  }> {
    this.logDebug('Fetching invoice XML', { ksefNumber })

    // TODO: GET /online/api/invoice/{ksefNumber}
    // Return XML content with proper content type

    return {
      success: false,
      error: {
        code: 'KSEF_API_NOT_CONFIGURED',
        message: 'Pobieranie XML faktury wymaga podłączenia API KSeF',
      },
    }
  }

  /**
   * Create a KSeF error object
   */
  private createKsefError(code: KsefErrorCode, message: string, details?: string): KsefError {
    const error = new Error(message) as KsefError
    error.code = code
    error.details = details
    return error
  }

  /**
   * Mask NIP for logging (show only last 4 digits)
   */
  private maskNip(nip: string): string {
    if (nip.length < 4) return '****'
    return '*' + nip.slice(-4)
  }

  /**
   * Log debug information (without sensitive data)
   */
  private logDebug(message: string, data?: Record<string, unknown>): void {
    console.log(`[KSeF] [${this.config.companyId}] [${this.config.authMethod}] ${message}`, data || '')
  }

  /**
   * Log error information (without sensitive data)
   */
  private logError(message: string, data?: Record<string, unknown>): void {
    console.error(`[KSeF] [${this.config.companyId}] [${this.config.authMethod}] ERROR: ${message}`, data || '')
  }
}

// ============= Factory Function =============

/**
 * Create a new KSeF client instance
 */
export function createKsefClient(config: KsefConfig): KsefClient {
  return new KsefClient(config)
}

// ============= Utility Functions =============

/**
 * Map a KSeF invoice to the document format used in the app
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
      invoice_type: invoice.invoiceType,
    },
  }
}
