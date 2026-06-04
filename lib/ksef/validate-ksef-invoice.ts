/**
 * KSeF Invoice Validation
 * Validates parsed invoices with descriptive error codes
 */

import type { ParsedKsefInvoice } from './parse-ksef-invoice-xml'

export const KsefProcessingErrors = {
  xmlEmpty: 'xmlEmpty',
  xmlInvalid: 'xmlInvalid',
  xmlParseFailed: 'xmlParseFailed',
  sellerMissing: 'sellerMissing',
  buyerMissing: 'buyerMissing',
  invoiceNumberMissing: 'invoiceNumberMissing',
  issueDateMissing: 'issueDateMissing',
  amountMissing: 'amountMissing',
  itemsMissing: 'itemsMissing',
  companyNipNotFound: 'companyNipNotFound',
  duplicateInvoice: 'duplicateInvoice',
  xmlStorageSaveFailed: 'xmlStorageSaveFailed',
  invoiceSaveFailed: 'invoiceSaveFailed',
  invoiceItemsSaveFailed: 'invoiceItemsSaveFailed',
  serviceNotConfigured: 'serviceNotConfigured',
  authorizationFailed: 'authorizationFailed',
  noPermission: 'noPermission',
  connectionFailed: 'connectionFailed',
  unknownError: 'unknownError',
}

export interface ValidationError {
  code: string
  message: string
}

export interface ValidationWarning {
  code: string
  message: string
}

export interface ValidationResult {
  valid: boolean
  errors: ValidationError[]
  warnings: ValidationWarning[]
}

/**
 * Validate parsed KSeF invoice
 */
export function validateParsedKsefInvoice(parsed: ParsedKsefInvoice): ValidationResult {
  const errors: ValidationError[] = []
  const warnings: ValidationWarning[] = []

  // Check invoice number
  if (!parsed.invoiceNumber || parsed.invoiceNumber === 'UNKNOWN' || parsed.invoiceNumber === 'PARSING_ERROR') {
    errors.push({
      code: KsefProcessingErrors.invoiceNumberMissing,
      message: 'Numer faktury jest wymagany',
    })
  }

  // Check issue date
  if (!parsed.dates.issueDate) {
    errors.push({
      code: KsefProcessingErrors.issueDateMissing,
      message: 'Data wystawienia faktury jest wymagana',
    })
  }

  // Check seller data
  if (!parsed.seller.name && !parsed.seller.nip) {
    errors.push({
      code: KsefProcessingErrors.sellerMissing,
      message: 'Dane sprzedawcy (nazwa lub NIP) są wymagane',
    })
  }

  // Check buyer data
  if (!parsed.buyer.name && !parsed.buyer.nip) {
    errors.push({
      code: KsefProcessingErrors.buyerMissing,
      message: 'Dane nabywcy (nazwa lub NIP) są wymagane',
    })
  }

  // Check amounts
  if (
    parsed.amounts.gross === undefined &&
    parsed.amounts.net === undefined &&
    parsed.items.length === 0
  ) {
    errors.push({
      code: KsefProcessingErrors.amountMissing,
      message: 'Kwota brutto, netto lub pozycje faktury są wymagane',
    })
  }

  // Check items
  if (parsed.items.length === 0 && !parsed.amounts.gross && !parsed.amounts.net) {
    errors.push({
      code: KsefProcessingErrors.itemsMissing,
      message: 'Faktura musi mieć przynajmniej jedną pozycję lub kwotę',
    })
  }

  // Check direction
  if (parsed.direction === 'unknown') {
    warnings.push({
      code: KsefProcessingErrors.companyNipNotFound,
      message: 'Kierunek faktury nie mógł być określony - sprawdź czy NIP firmy jest obecny',
    })
  }

  // Check for parser warnings
  if (parsed.parserWarnings.length > 0) {
    parsed.parserWarnings.forEach((warning) => {
      warnings.push({
        code: 'xmlParseWarning',
        message: warning,
      })
    })
  }

  // Check for missing items in invoice type
  if (parsed.invoiceType === 'PARSING_ERROR') {
    warnings.push({
      code: 'typeUnknown',
      message: 'Typ faktury nie mógł być określony',
    })
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  }
}

/**
 * Check if invoice appears to be a duplicate based on key fields
 */
export function isDuplicateInvoice(
  invoiceNumber: string,
  issueDate: string | undefined,
  grossAmount: number | undefined,
  sellerNip: string | undefined,
  buyerNip: string | undefined,
  existingInvoices: Array<{
    invoice_number?: string
    issue_date?: string
    gross_amount?: number
    seller_nip?: string
    buyer_nip?: string
  }>
): boolean {
  if (!invoiceNumber) return false

  for (const existing of existingInvoices) {
    // Exact match on invoice_number is automatic duplicate
    if (existing.invoice_number === invoiceNumber) {
      return true
    }

    // Fuzzy match: same invoice number, date, amount and parties
    if (
      existing.invoice_number === invoiceNumber &&
      existing.issue_date === issueDate &&
      existing.gross_amount === grossAmount &&
      ((sellerNip && existing.seller_nip === sellerNip) ||
        (buyerNip && existing.buyer_nip === buyerNip))
    ) {
      return true
    }
  }

  return false
}
