'use client'

import type { Invoice, InvoicePayment, PaymentStatus } from './types'

/**
 * Oblicza sumę opłaconych kwot dla faktury
 */
export function calculatePaidAmount(payments: InvoicePayment[]): number {
  return payments.reduce((sum, payment) => sum + payment.amount, 0)
}

/**
 * Oblicza pozostałą do zapłaty kwotę
 */
export function calculateRemainingAmount(grossAmount: number, paidAmount: number): number {
  return Math.max(0, grossAmount - paidAmount)
}

/**
 * Określa status płatności na podstawie kwot i terminu
 */
export function determinePaymentStatus(
  invoice: Invoice,
  paidAmount: number
): PaymentStatus {
  if (invoice.status === 'cancelled') {
    return 'cancelled'
  }
  
  if (paidAmount >= invoice.gross_amount) {
    return 'paid'
  }
  
  if (paidAmount > 0) {
    return 'partially_paid'
  }
  
  // Check if overdue
  const dueDate = new Date(invoice.due_date)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  
  if (dueDate < today) {
    return 'overdue'
  }
  
  return 'unpaid'
}

/**
 * Waliduje czy można dodać płatność do faktury
 */
export function canAddPaymentToInvoice(invoice: Invoice, paymentAmount: number): {
  valid: boolean
  reason?: string
} {
  if (invoice.status === 'cancelled') {
    return { valid: false, reason: 'Nie można dodać płatności do anulowanej faktury' }
  }
  
  if (invoice.status === 'draft') {
    return { valid: false, reason: 'Faktura jest w wersji roboczej' }
  }
  
  const paidAmount = invoice.paid_amount || 0
  const remainingAmount = invoice.gross_amount - paidAmount
  
  if (paymentAmount > remainingAmount) {
    return { 
      valid: false, 
      reason: `Płatność przekracza pozostałą kwotę (${remainingAmount} PLN)` 
    }
  }
  
  if (paymentAmount <= 0) {
    return { 
      valid: false, 
      reason: 'Kwota płatności musi być większa od 0' 
    }
  }
  
  return { valid: true }
}

/**
 * Formatuje status płatności na polski
 */
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'Nieopłacona',
  partially_paid: 'Częściowo opłacona',
  paid: 'Opłacona',
  overdue: 'Po terminie',
  cancelled: 'Anulowana',
  refunded: 'Zwrócona',
}

/**
 * Zwraca kolor dla statusu płatności
 */
export function getPaymentStatusColor(status: PaymentStatus): string {
  const colors: Record<PaymentStatus, string> = {
    unpaid: 'bg-red-50 text-red-700 border-red-200',
    partially_paid: 'bg-amber-50 text-amber-700 border-amber-200',
    paid: 'bg-green-50 text-green-700 border-green-200',
    overdue: 'bg-red-50 text-red-700 border-red-200',
    cancelled: 'bg-gray-50 text-gray-700 border-gray-200',
    refunded: 'bg-blue-50 text-blue-700 border-blue-200',
  }
  return colors[status]
}

/**
 * Zwraca ikonę dla metody płatności
 */
export function getPaymentMethodLabel(method: string): string {
  const labels: Record<string, string> = {
    transfer: 'Przelew bankowy',
    cash: 'Gotówka',
    card: 'Karta kredytowa',
    blik: 'BLIK',
    online: 'Płatność online',
    other: 'Inna metoda',
  }
  return labels[method] || method
}

/**
 * Sprawdza czy faktura jest zagrożona zalegością
 */
export function isOverdueWarning(invoice: Invoice): boolean {
  const dueDate = new Date(invoice.due_date)
  const today = new Date()
  const daysUntilDue = Math.ceil((dueDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
  
  // Warn if due date is within 3 days and not fully paid
  return daysUntilDue <= 3 && daysUntilDue > 0 && (invoice.payment_status === 'unpaid' || invoice.payment_status === 'partially_paid')
}

/**
 * Formatuje datę płatności dla wyświetlenia
 */
export function formatPaymentDate(date: string): string {
  try {
    const d = new Date(date)
    return d.toLocaleDateString('pl-PL', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric'
    })
  } catch {
    return date
  }
}
