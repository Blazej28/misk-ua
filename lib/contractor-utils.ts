'use client'

import type { Contractor, Invoice } from './types'

/**
 * Waliduje numer NIP (polska suma kontrolna)
 */
export function validateNip(nip: string): boolean {
  const cleanNip = nip.replace(/[\s-]/g, '')
  if (cleanNip.length !== 10 || !/^\d{10}$/.test(cleanNip)) return false

  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7]
  const checksum = weights.reduce((sum, weight, i) => sum + weight * parseInt(cleanNip[i]), 0) % 11
  return checksum === parseInt(cleanNip[9])
}

/**
 * Formatuje numer NIP dla wyświetlenia (XXX-XXX-XX-XX)
 */
export function formatNip(nip: string): string {
  const clean = nip.replace(/[\s-]/g, '')
  if (clean.length !== 10) return nip
  return `${clean.slice(0, 3)}-${clean.slice(3, 6)}-${clean.slice(6, 8)}-${clean.slice(8, 10)}`
}

/**
 * Sprawdza czy kontrahent może być usunięty
 */
export function canDeleteContractor(contractor: Contractor, invoices: Invoice[]): boolean {
  return !invoices.some(i => i.contractor_id === contractor.id)
}

/**
 * Pobiera wszystkich kontrahentów firmy
 */
export function getCompanyContractors(contractors: Contractor[], companyId: string): Contractor[] {
  return contractors.filter(c => c.company_id === companyId)
}

/**
 * Filtruje kontrahentów po typie
 */
export function filterContractorsByType(
  contractors: Contractor[],
  type: 'all' | 'customer' | 'supplier'
): Contractor[] {
  switch (type) {
    case 'customer':
      return contractors.filter(c => c.is_customer)
    case 'supplier':
      return contractors.filter(c => c.is_supplier)
    default:
      return contractors
  }
}

/**
 * Wyszukuje kontrahentów po nazwie, NIP, email
 */
export function searchContractors(
  contractors: Contractor[],
  query: string
): Contractor[] {
  const lowerQuery = query.toLowerCase().trim()
  if (!lowerQuery) return contractors

  return contractors.filter(c =>
    c.name.toLowerCase().includes(lowerQuery) ||
    c.nip?.toLowerCase().includes(lowerQuery) ||
    c.email?.toLowerCase().includes(lowerQuery) ||
    c.city?.toLowerCase().includes(lowerQuery)
  )
}

/**
 * Pobiera liczbę faktur dla kontrahenta
 */
export function getContractorInvoiceCount(contractor: Contractor, invoices: Invoice[]): number {
  return invoices.filter(i => i.contractor_id === contractor.id).length
}

/**
 * Pobiera ostatnią fakturę dla kontrahenta
 */
export function getLastContractorInvoice(contractor: Contractor, invoices: Invoice[]): Invoice | undefined {
  return invoices
    .filter(i => i.contractor_id === contractor.id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0]
}

/**
 * Sortuje kontrahentów alfabetycznie
 */
export function sortContractors(contractors: Contractor[]): Contractor[] {
  return [...contractors].sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Zwraca typ kontrahenta jako string
 */
export function getContractorTypeLabel(contractor: Contractor): string {
  if (contractor.is_customer && contractor.is_supplier) return 'Klient i dostawca'
  if (contractor.is_customer) return 'Klient'
  if (contractor.is_supplier) return 'Dostawca'
  return 'Nieokreślony typ'
}
