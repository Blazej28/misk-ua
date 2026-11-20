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

import axios from 'axios'
import { fetchAllInvoiceMetadata, splitRange } from '@/lib/ksef/metadata'
import { createSign, createHash } from 'crypto'
import { ExclusiveCanonicalization } from 'xml-crypto'
import { DOMParser } from '@xmldom/xmldom'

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
  certificateRef?: string
  tokenRef?: string
  canReceiveInvoices: boolean
  canSendInvoices: boolean
}

export interface KsefSession {
  sessionToken: string
  timestamp: string
  expiresAt: string
}

export interface KsefInvoice {
  ksefNumber: string
  invoiceNumber: string
  issuerNip: string
  issuerName: string
  recipientNip: string
  recipientName: string
  issueDate: string
  saleDate: string
  dueDate: string
  netAmount: number
  vatAmount: number
  grossAmount: number
  currency: string
  invoiceType: string
  receivedAt: string
  rawPayload?: Record<string, unknown>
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

const KSEF_BASE = 'https://api.ksef.mf.gov.pl/v2'
const POLL_INTERVAL = 5000
const POLL_TIMEOUT = 600000

function getCertPem(): string {
  const raw = process.env.KSEF_CERT_PEM
  if (!raw) throw new Error('KSEF_CERT_PEM is not set')
  return raw.replace(/\\n/g, '\n')
}

function getCertKey(): string {
  const raw = process.env.KSEF_CERT_KEY
  if (!raw) throw new Error('KSEF_CERT_KEY is not set')
  return raw.replace(/\\n/g, '\n')
}

function getCertPassword(): string {
  return process.env.KSEF_CERT_PASSWORD ?? ''
}

function sha256Base64(data: Buffer): string {
  return createHash('sha256').update(data).digest('base64')
}

function canonicalize(xmlString: string): Buffer {
  const doc = new DOMParser().parseFromString(xmlString, 'application/xml')
  const c14n = new ExclusiveCanonicalization()
  return Buffer.from(c14n.process(doc.documentElement) as string, 'utf8')
}

function signEcdsa(data: Buffer, keyPem: string, password: string): string {
  const s = createSign('SHA256')
  s.update(data)
  s.end()
  return s.sign({ key: keyPem, passphrase: password, dsaEncoding: 'ieee-p1363' }).toString('base64')
}

function sleep(ms: number) {
  return new Promise(r => setTimeout(r, ms))
}

// ============= KSeF Client Class =============

export class KsefClient {
  private config: KsefConfig
  private _accessToken: string | null = null
  private _refreshToken: string | null = null
  private _tokenValidUntil: Date | null = null

  constructor(config: KsefConfig) {
    this.config = config
  }

  setTokens(at: string, rt: string, validUntil: string) {
    this._accessToken = at
    this._refreshToken = rt
    this._tokenValidUntil = new Date(validUntil)
  }

  getStoredAccessToken(): string | null {
    return this._accessToken
  }

  getStoredRefreshToken(): string | null {
    return this._refreshToken
  }

  isTokenValid(): boolean {
    if (!this._accessToken || !this._tokenValidUntil) return false
    return Date.now() < this._tokenValidUntil.getTime() - 60000
  }

  async authenticateXades(contextNip: string): Promise<{ accessToken: string; refreshToken: string; validUntil: string; canReceiveInvoices: boolean; canSendInvoices: boolean; certValid: boolean; hasPermissions: boolean }> {
    console.log('[KSeF] authenticateXades called with NIP:', contextNip)
    if (!contextNip || contextNip === 'undefined') {
      throw new Error(`authenticateXades: contextNip is required, received: "${contextNip}"`)
    }
    const { data: ch } = await axios.post(`${KSEF_BASE}/auth/challenge`)
    const signedXml = this._buildXadesXml(ch.challenge, contextNip)
    
    // Step 3: submit XAdES — this tells us if CERTIFICATE is valid
    let authData: any
    try {
      const { data } = await axios.post(`${KSEF_BASE}/auth/xades-signature`, signedXml, {
        headers: { 'Content-Type': 'application/xml', Accept: 'application/json' }
      })
      authData = data
    } catch (submitError: any) {
      // Certificate rejected by KSeF (bad signature, expired cert, etc.)
      const ksefCode = submitError.response?.data?.exception?.exceptionDetailList?.[0]?.exceptionCode
      console.error('[KSeF] XAdES submission failed - cert invalid:', { ksefCode, message: submitError.message })
      throw Object.assign(submitError, { certInvalid: true, ksefCode, certValid: false, hasPermissions: false })
    }

    const { referenceNumber, authenticationToken } = authData
    const deadline = Date.now() + POLL_TIMEOUT
    let finalStatusCode = 0

    // Step 4: poll status
    while (Date.now() < deadline) {
      await sleep(POLL_INTERVAL)
      const { data: st } = await axios.get(`${KSEF_BASE}/auth/${referenceNumber}`, {
        headers: { Authorization: `Bearer ${authenticationToken.token}` }
      })

      finalStatusCode = st?.status?.code

      if (finalStatusCode === 200) break  // success
      if (finalStatusCode === 415) {
        // Certificate is VALID but no permissions for this context
        console.warn('[KSeF] Auth 415: Certificate valid but no permissions for this client')
        throw Object.assign(
          new Error(`Brak uprawnień — firma musi nadać uprawnienia biuru w portalu KSeF (https://ap.ksef.mf.gov.pl/web/)`),
          { noPermissions: true, certValid: true, hasPermissions: false, statusCode: 415 }
        )
      }
      if (finalStatusCode !== 100) {
        console.error('[KSeF] Auth failed with status:', finalStatusCode, st?.status?.description)
        throw new Error(`Uwierzytelnienie nieudane (kod ${finalStatusCode}): ${st?.status?.description}`)
      }
    }

    // Step 5: redeem tokens
    const { data: tokens } = await axios.post(`${KSEF_BASE}/auth/token/redeem`, {}, {
      headers: { Authorization: `Bearer ${authenticationToken.token}` }
    })

    this._accessToken = tokens.accessToken.token
    this._refreshToken = tokens.refreshToken.token
    this._tokenValidUntil = new Date(tokens.accessToken.validUntil)

    // Step 6: Read real permissions from KSeF JWT token payload
    let canReceiveInvoices = false
    let canSendInvoices = false

    try {
      const jwtPayload = tokens.accessToken.token.split('.')[1]
      const decoded = JSON.parse(Buffer.from(jwtPayload, 'base64url').toString('utf8'))

      console.log('[KSeF] JWT decoded:', JSON.stringify(decoded))

      // KSeF uses "per" field — JSON string containing array of permission strings
      // Known values: "Owner", "InvoiceRead", "InvoiceWrite", "InvoiceReadWrite"
      let permissions: string[] = []

      try {
        // "per" is a JSON-encoded string like "[\"Owner\"]" or "[\"InvoiceRead\",\"InvoiceWrite\"]"
        const perRaw = decoded.per ?? decoded.pec ?? '[]'
        permissions = JSON.parse(perRaw)
      } catch {
        permissions = []
      }

      console.log('[KSeF] Permissions from JWT:', permissions)

      // "Owner" has all permissions
      if (permissions.includes('Owner')) {
        canReceiveInvoices = true
        canSendInvoices = true
      } else {
        canReceiveInvoices = permissions.some(p =>
          p.includes('InvoiceRead') || p.includes('InvoiceReadWrite') || p.includes('Read')
        )
        canSendInvoices = permissions.some(p =>
          p.includes('InvoiceWrite') || p.includes('InvoiceReadWrite') || p.includes('Write')
        )
      }

      // Fallback: if JWT parsing gives nothing but auth passed — use probe results
      if (!canReceiveInvoices && !canSendInvoices) {
        console.log('[KSeF] No permissions in JWT per/pec — running invoice probe')
        
        const now = new Date()
        const ago = new Date(now)
        ago.setDate(ago.getDate() - 1)
        const dateRange = {
          dateType: 'PermanentStorage',
          from: ago.toISOString(),
          to: now.toISOString(),
        }
        const probeHeaders = {
          Authorization: `Bearer ${this._accessToken}`,
          'Content-Type': 'application/json',
        }

        try {
          await axios.post(`${KSEF_BASE}/invoices/query/metadata`,
            { subjectType: 'Subject2', dateRange },
            { headers: probeHeaders }
          )
          canReceiveInvoices = true
        } catch { canReceiveInvoices = false }

        try {
          await axios.post(`${KSEF_BASE}/invoices/query/metadata`,
            { subjectType: 'Subject1', dateRange },
            { headers: probeHeaders }
          )
          canSendInvoices = true
        } catch { canSendInvoices = false }
      }

      console.log('[KSeF] Final permissions:', { canReceiveInvoices, canSendInvoices, contextNip })

    } catch (jwtError: any) {
      console.error('[KSeF] JWT decode failed:', jwtError.message)
      // Last resort fallback — auth passed so assume at least read
      canReceiveInvoices = true
      canSendInvoices = false
    }

    return {
      accessToken: tokens.accessToken.token,
      refreshToken: tokens.refreshToken.token,
      validUntil: tokens.accessToken.validUntil,
      canReceiveInvoices,
      canSendInvoices,
      certValid: true,
      hasPermissions: canReceiveInvoices || canSendInvoices,
    }
  }

  async refreshAccessToken(): Promise<string> {
    if (!this._refreshToken) throw new Error('No refresh token')

    const { data } = await axios.post(`${KSEF_BASE}/auth/token/refresh`, {}, {
      headers: { Authorization: `Bearer ${this._refreshToken}` }
    })

    this._accessToken = data.accessToken.token
    this._tokenValidUntil = new Date(data.accessToken.validUntil)

    return this._accessToken!
  }

  private async _ensureToken(nip: string): Promise<string> {
    if (this.isTokenValid()) return this._accessToken!
    if (this._refreshToken) return this.refreshAccessToken()
    const r = await this.authenticateXades(nip)
    return r.accessToken
  }

  async fetchInvoiceMetadata(contextNip: string, options?: {
    dateFrom?: string
    dateTo?: string
    subjectTypes?: string[]
  }): Promise<Array<{ subjectType: string; invoices: any[]; hasMore: boolean; isTruncated: boolean }>> {
    const token = await this._ensureToken(contextNip)

    const now = new Date()
    const ago = new Date(now)
    ago.setDate(ago.getDate() - 30)

    const from = new Date(options?.dateFrom ?? ago.toISOString())
    let to = new Date(options?.dateTo ?? now.toISOString())
    // Data „do” bez godziny = cały dzień; nie w przyszłości
    if (options?.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(options.dateTo)) to = new Date(`${options.dateTo}T23:59:59.999Z`)
    if (to > now) to = now

    const subjectTypes = options?.subjectTypes ?? ['Subject1', 'Subject2']
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

    // Wszystkie strony (KSeF domyślnie daje 10) i okresy po maks. 3 miesiące
    const out: Array<{ subjectType: string; invoices: any[]; hasMore: boolean; isTruncated: boolean }> = []
    for (const subjectType of subjectTypes) {
      const invoices: any[] = []
      for (const chunk of splitRange(from, to)) {
        invoices.push(...(await fetchAllInvoiceMetadata(headers, subjectType, chunk.from, chunk.to)))
      }
      out.push({ subjectType, invoices, hasMore: false, isTruncated: false })
    }
    return out
  }

  async downloadInvoiceXml(contextNip: string, ksefNumber: string): Promise<string> {
    const token = await this._ensureToken(contextNip)
    const { data } = await axios.get(`${KSEF_BASE}/invoices/ksef/${ksefNumber}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/xml' },
      responseType: 'text',
    })
    return data
  }

  async testConnection(): Promise<KsefConnectionTestResult> {
    try {
      if (!process.env.KSEF_CERT_PEM || !process.env.KSEF_CERT_KEY) {
        return {
          success: false,
          authenticated: false,
          authorized: false,
          errorCode: 'KSEF_CERTIFICATE_MISSING',
          errorMessage: 'Brak certyfikatu'
        }
      }

      await this.authenticateXades(this.config.nip)
      return { success: true, authenticated: true, authorized: true }
    } catch (e: any) {
      return {
        success: false,
        authenticated: false,
        authorized: false,
        errorCode: 'KSEF_CONNECTION_FAILED',
        errorMessage: e.message
      }
    }
  }

  async fetchIncomingInvoices(dateFrom?: string, dateTo?: string): Promise<KsefSyncResult> {
    try {
      const results = await this.fetchInvoiceMetadata(this.config.nip, {
        dateFrom,
        dateTo,
        subjectTypes: ['Subject2']
      })
      const invoices = results.flatMap(r => r.invoices.map((inv: any) => this._mapInvoice(inv)))
      return { success: true, invoices, totalCount: invoices.length, hasMore: false }
    } catch (e: any) {
      return {
        success: false,
        invoices: [],
        totalCount: 0,
        hasMore: false,
        error: { code: 'KSEF_INVOICE_FETCH_FAILED', message: e.message }
      }
    }
  }

  async fetchOutgoingInvoices(dateFrom?: string, dateTo?: string): Promise<KsefSyncResult> {
    try {
      const results = await this.fetchInvoiceMetadata(this.config.nip, {
        dateFrom,
        dateTo,
        subjectTypes: ['Subject1']
      })
      const invoices = results.flatMap(r => r.invoices.map((inv: any) => this._mapInvoice(inv)))
      return { success: true, invoices, totalCount: invoices.length, hasMore: false }
    } catch (e: any) {
      return {
        success: false,
        invoices: [],
        totalCount: 0,
        hasMore: false,
        error: { code: 'KSEF_INVOICE_FETCH_FAILED', message: e.message }
      }
    }
  }

  async fetchInvoiceXml(ksefNumber: string): Promise<{ success: boolean; xml?: string; error?: KsefError }> {
    try {
      const xml = await this.downloadInvoiceXml(this.config.nip, ksefNumber)
      return { success: true, xml }
    } catch (e: any) {
      const err = new Error(e.message) as KsefError
      err.code = 'KSEF_INVOICE_FETCH_FAILED'
      return { success: false, error: err }
    }
  }

  private _mapInvoice(inv: any): KsefInvoice {
    return {
      ksefNumber: inv.ksefNumber,
      invoiceNumber: inv.invoiceNumber,
      issuerNip: inv.seller?.nip ?? '',
      issuerName: inv.seller?.name ?? '',
      recipientNip: inv.buyer?.identifier?.value ?? '',
      recipientName: inv.buyer?.name ?? '',
      issueDate: inv.issueDate,
      saleDate: inv.issueDate,
      dueDate: inv.issueDate,
      netAmount: inv.netAmount,
      vatAmount: inv.vatAmount,
      grossAmount: inv.grossAmount,
      currency: inv.currency,
      invoiceType: inv.invoiceType,
      receivedAt: inv.acquisitionDate,
    }
  }

  private _buildXadesXml(challenge: string, contextNip: string): string {
    if (!contextNip || contextNip === 'undefined') {
      throw new Error(`contextNip is required for XAdES XML building — received: "${contextNip}"`)
    }
    const certPem = getCertPem()
    const keyPem = getCertKey()
    const password = getCertPassword()

    const certBody = certPem
      .split('\n')
      .filter((l) => !l.startsWith('-----') && l.trim() !== '')
      .join('')

    const certDigest = sha256Base64(Buffer.from(certBody, 'base64'))
    const signingTime = new Date().toISOString()
    const signatureId = 'Signature-1'
    const signedPropertiesId = 'SignedProperties-1'

    const docXml = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<AuthTokenRequest',
      ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
      ' xmlns:xsd="http://www.w3.org/2001/XMLSchema"',
      ' xmlns="http://ksef.mf.gov.pl/auth/token/2.1">',
      `<Challenge>${challenge}</Challenge>`,
      `<ContextIdentifier><Nip>${contextNip}</Nip></ContextIdentifier>`,
      '<SubjectIdentifierType>certificateSubject</SubjectIdentifierType>',
      '</AuthTokenRequest>',
    ].join('')

    const docDigest = sha256Base64(canonicalize(docXml))

    const signedPropertiesXml = [
      '<xades:SignedProperties',
      ' xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"',
      ' xmlns:ds="http://www.w3.org/2000/09/xmldsig#"',
      ` Id="${signedPropertiesId}">`,
      '<xades:SignedSignatureProperties>',
      `<xades:SigningTime>${signingTime}</xades:SigningTime>`,
      '<xades:SigningCertificateV2><xades:Cert><xades:CertDigest>',
      '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>',
      `<ds:DigestValue>${certDigest}</ds:DigestValue>`,
      '</xades:CertDigest></xades:Cert></xades:SigningCertificateV2>',
      '</xades:SignedSignatureProperties>',
      '</xades:SignedProperties>',
    ].join('')

    const signedPropsDigest = sha256Base64(canonicalize(signedPropertiesXml))

    const signedInfoXml = [
      '<ds:SignedInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">',
      '<ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>',
      '<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/>',
      '<ds:Reference URI="">',
      '<ds:Transforms>',
      '<ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>',
      '<ds:Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>',
      '</ds:Transforms>',
      '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>',
      `<ds:DigestValue>${docDigest}</ds:DigestValue>`,
      '</ds:Reference>',
      `<ds:Reference URI="#${signedPropertiesId}" Type="http://uri.etsi.org/01903#SignedProperties">`,
      '<ds:Transforms><ds:Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/></ds:Transforms>',
      '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>',
      `<ds:DigestValue>${signedPropsDigest}</ds:DigestValue>`,
      '</ds:Reference>',
      '</ds:SignedInfo>',
    ].join('')

    const signedInfoCanon = canonicalize(signedInfoXml)
    const signatureValue = signEcdsa(signedInfoCanon, keyPem, password)

    const signatureBlock = [
      `<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Id="${signatureId}">`,
      signedInfoXml,
      `<ds:SignatureValue>${signatureValue}</ds:SignatureValue>`,
      '<ds:KeyInfo><ds:X509Data>',
      `<ds:X509Certificate>${certBody}</ds:X509Certificate>`,
      '</ds:X509Data></ds:KeyInfo>',
      '<ds:Object>',
      `<xades:QualifyingProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Target="#${signatureId}">`,
      `<xades:SignedProperties Id="${signedPropertiesId}">`,
      '<xades:SignedSignatureProperties>',
      `<xades:SigningTime>${signingTime}</xades:SigningTime>`,
      '<xades:SigningCertificateV2><xades:Cert><xades:CertDigest>',
      '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>',
      `<ds:DigestValue>${certDigest}</ds:DigestValue>`,
      '</xades:CertDigest></xades:Cert></xades:SigningCertificateV2>',
      '</xades:SignedSignatureProperties>',
      '</xades:SignedProperties>',
      '</xades:QualifyingProperties>',
      '</ds:Object>',
      '</ds:Signature>',
    ].join('')

    return docXml.replace('</AuthTokenRequest>', `${signatureBlock}</AuthTokenRequest>`)
  }
}

// ============= Factory Function =============

export function createKsefClient(config: KsefConfig): KsefClient {
  return new KsefClient(config)
}

// ============= Helper Function =============

export function mapKsefInvoiceToDocument(invoice: KsefInvoice) {
  return {
    ksefNumber: invoice.ksefNumber,
    invoiceNumber: invoice.invoiceNumber,
    issuerNip: invoice.issuerNip,
    issuerName: invoice.issuerName,
    recipientNip: invoice.recipientNip,
    recipientName: invoice.recipientName,
    issueDate: invoice.issueDate,
    saleDate: invoice.saleDate,
    dueDate: invoice.dueDate,
    netAmount: invoice.netAmount,
    vatAmount: invoice.vatAmount,
    grossAmount: invoice.grossAmount,
    currency: invoice.currency,
    invoiceType: invoice.invoiceType,
    receivedAt: invoice.receivedAt,
  }
}
