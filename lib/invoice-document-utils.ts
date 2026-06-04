/**
 * Generuje numer dla korekty faktury
 * Format: KOR/2024/001 lub KOR/{original_invoice_number}
 */
export function generateCorrectionNumber(originalNumber: string, year: number = new Date().getFullYear()): string {
  return `KOR/${year}/${Math.floor(Math.random() * 1000)
    .toString()
    .padStart(3, '0')}`
}

/**
 * Generuje numer dla faktury zaliczkowej
 * Format: ZAL/2024/001
 */
export function generateAdvanceNumber(year: number = new Date().getFullYear()): string {
  return `ZAL/${year}/${Math.floor(Math.random() * 1000)
    .toString()
    .padStart(3, '0')}`
}

/**
 * Generuje numer dla faktury końcowej
 * Format: FIN/2024/001
 */
export function generateFinalNumber(year: number = new Date().getFullYear()): string {
  return `FIN/${year}/${Math.floor(Math.random() * 1000)
    .toString()
    .padStart(3, '0')}`
}

'use client'

import type { Invoice, InvoiceStatus, InvoiceType } from './types'
import { INVOICE_DOCUMENT_RULES } from './types'

/**
 * Sprawdza czy można wystawić fakturę korygującą dla danej faktury
 */
export function canCreateCorrection(invoice: Invoice): { allowed: boolean; reason?: string } {
  if (!invoice.id) return { allowed: false, reason: 'Brak ID faktury' }
  
  // Only for issued/sent/paid invoices
  if (!INVOICE_DOCUMENT_RULES.correction.allowedSourceStatuses.includes(invoice.status)) {
    return { 
      allowed: false, 
      reason: `Korektę można wystawić tylko dla faktury w statusie: ${INVOICE_DOCUMENT_RULES.correction.allowedSourceStatuses.join(', ')}` 
    }
  }
  
  // Only for vat/non_vat
  if (!INVOICE_DOCUMENT_RULES.correction.baseTypes.includes(invoice.invoice_type as any)) {
    return { 
      allowed: false, 
      reason: 'Korektę można wystawić tylko do faktury VAT lub bez VAT' 
    }
  }
  
  // Cannot be correction itself
  if (invoice.invoice_type === 'correction') {
    return { 
      allowed: false, 
      reason: 'Nie można wystawić korekty do korekty' 
    }
  }
  
  return { allowed: true }
}

/**
 * Sprawdza czy można użyć faktury jako zaliczki w fakturze końcowej
 */
export function canUseAsAdvanceInvoice(invoice: Invoice): boolean {
  return (
    invoice.invoice_type === 'advance' &&
    (invoice.status === 'issued' || invoice.status === 'sent' || invoice.status === 'paid')
  )
}

/**
 * Sprawdza czy można wystawić fakturę końcową z daną zaliczką
 */
export function canCreateFinalFromAdvance(advanceInvoice: Invoice): { allowed: boolean; reason?: string } {
  if (advanceInvoice.invoice_type !== 'advance') {
    return { allowed: false, reason: 'To nie jest faktura zaliczkowa' }
  }
  
  if (!['issued', 'sent', 'paid'].includes(advanceInvoice.status)) {
    return { 
      allowed: false, 
      reason: 'Faktura zaliczkowa musi być wystawiona, wysłana lub opłacona' 
    }
  }
  
  return { allowed: true }
}

/**
 * Oblicza wartości dla faktury korygującej
 */
export interface CorrectionCalculation {
  originalValue: number
  correctionValue: number
  finalValue: number
  difference: number
}

export function calculateCorrectionValues(
  originalAmount: number,
  correctionAmount: number,
): CorrectionCalculation {
  return {
    originalValue: originalAmount,
    correctionValue: correctionAmount,
    finalValue: originalAmount + correctionAmount,
    difference: correctionAmount,
  }
}

/**
 * Oblicza wartości dla faktury końcowej z zaliczkami
 */
export interface FinalInvoiceCalculation {
  totalGrossAmount: number
  advanceTotalAmount: number
  remainingAmount: number
  advanceCount: number
}

export function calculateFinalInvoiceValues(
  finalInvoiceGross: number,
  advanceInvoices: Invoice[],
): FinalInvoiceCalculation {
  const advanceTotal = advanceInvoices.reduce((sum, inv) => sum + (inv.gross_amount || 0), 0)
  
  return {
    totalGrossAmount: finalInvoiceGross,
    advanceTotalAmount: advanceTotal,
    remainingAmount: Math.max(0, finalInvoiceGross - advanceTotal),
    advanceCount: advanceInvoices.length,
  }
}

/**
 * Sprawdza czy faktura została już użyta w innej fakturze końcowej
 */
export function isAdvanceUsedInFinal(
  advanceInvoice: Invoice,
  allInvoices: Invoice[],
): boolean {
  return allInvoices.some(
    inv =>
      inv.invoice_type === 'final' &&
      inv.advance_invoice_ids_linked?.includes(advanceInvoice.id),
  )
}

/**
 * Generuje powód korekty na podstawie pól
 */
export function generateCorrectionReason(correctedFields: string[]): string {
  const fieldLabels: Record<string, string> = {
    'quantity': 'zmiana ilości',
    'unit_price': 'zmiana ceny jednostkowej',
    'vat_rate': 'zmiana stawki VAT',
    'gross_amount': 'zmiana kwoty brutto',
    'contractor': 'zmiana kontrahenta',
    'description': 'zmiana opisu',
    'payment_terms': 'zmiana terminów płatności',
  }
  
  const labels = correctedFields
    .map(field => fieldLabels[field] || field)
    .filter(Boolean)
  
  if (labels.length === 0) return 'Korekta faktury'
  if (labels.length === 1) return `Korekta ${labels[0]}`
  
  return `Korekta: ${labels.join(', ')}`
}

/**
 * Sprawdza czy dokument powinien być przesłany do KSeF
 */
export function shouldSendToKsef(invoice: Invoice): boolean {
  // Jeśli faktura pierwotna była wysłana do KSeF, korekta też powinna
  if (invoice.invoice_type === 'correction' && invoice.related_document_id) {
    return true
  }
  
  // Dokumenty już wysłane
  if (invoice.ksef_status && !['not_sent', 'error', 'rejected'].includes(invoice.ksef_status)) {
    return false
  }
  
  // Standardowe faktury VAT
  return invoice.invoice_type === 'vat' || invoice.invoice_type === 'correction'
}

/**
 * Waliduje całość faktury korygującej
 */
export function validateCorrectionInvoice(
  correction: Invoice,
  sourceInvoice: Invoice,
): { valid: boolean; errors: string[] } {
  const errors: string[] = []
  
  if (correction.invoice_type !== 'correction') {
    errors.push('Typ dokumentu musi być "korekta"')
  }
  
  if (!correction.related_document_id) {
    errors.push('Brak referencji do faktury źródłowej')
  }
  
  if (!correction.correction_reason) {
    errors.push('Brak powodu korekty')
  }
  
  if (sourceInvoice.contractor_id !== correction.contractor_id) {
    errors.push('Kontrahent korekty musi być taki sam jak w fakturze źródłowej')
  }
  
  if (!correction.corrected_fields || correction.corrected_fields.length === 0) {
    errors.push('Nie wskazano pól, które zostały skorygowane')
  }
  
  return {
    valid: errors.length === 0,
    errors,
  }
}

/**
 * Waliduje całość faktury końcowej
 */
export function validateFinalInvoice(
  finalInvoice: Invoice,
  advanceInvoices: Invoice[],
): { valid: boolean; errors: string[] } {
  const errors: string[] = []
  
  if (finalInvoice.invoice_type !== 'final') {
    errors.push('Typ dokumentu musi być "faktura końcowa"')
  }
  
  if (!finalInvoice.advance_invoice_ids_linked || finalInvoice.advance_invoice_ids_linked.length === 0) {
    errors.push('Faktura końcowa musi zawierać co najmniej jedną zaliczkę')
  }
  
  // Wszystkie zaliczki muszą pochodzić od tego samego kontrahenta
  const uniqueContractors = new Set(advanceInvoices.map(inv => inv.contractor_id))
  if (uniqueContractors.size > 1) {
    errors.push('Wszystkie zaliczki muszą być od tego samego kontrahenta')
  }
  
  if (uniqueContractors.size === 1) {
    const advanceContractor = [...uniqueContractors][0]
    if (advanceContractor !== finalInvoice.contractor_id) {
      errors.push('Kontrahent faktury końcowej musi być taki sam jak w zaliczkach')
    }
  }
  
  const totalAdvance = advanceInvoices.reduce((sum, inv) => sum + inv.gross_amount, 0)
  if (finalInvoice.gross_amount < totalAdvance) {
    errors.push('Kwota faktury końcowej nie może być mniejsza niż suma zaliczek')
  }
  
  return {
    valid: errors.length === 0,
    errors,
  }
}
