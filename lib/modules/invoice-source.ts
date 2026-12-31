import { round2 } from '@/lib/utils'

/**
 * Faktura z modułu branżowego (np. ze zlecenia serwisowego): /invoices/new?modul=<źródło>&ids=<id,…>.
 * Formularz dostaje nabywcę i pozycje z /api/moduly/faktura, a przy pierwszym zapisie serwer wiąże rekord z fakturą.
 */
export const INVOICE_SOURCES = ['zlecenia', 'czas', 'wypozyczenia', 'najem', 'karnety', 'agencja'] as const
export type InvoiceSource = (typeof INVOICE_SOURCES)[number]
export const isInvoiceSource = (v: unknown): v is InvoiceSource =>
  typeof v === 'string' && (INVOICE_SOURCES as readonly string[]).includes(v)

export interface ModuleInvoice {
  ids: string[]
  calc_from: 'net' | 'gross'
  buyer: { name: string; nip: string; address: string; postal_code: string; city: string; email: string }
  items: { name: string; unit: string; quantity: number; unit_price: number; vat_rate: string }[]
  notes: string
  /** Termin płatności z umowy (np. najmu); bez niego obowiązuje domyślny z ustawień faktur */
  due_date?: string
  /** Dzień wpłaty zapisany w module: klient już zapłacił, a faktura domyślnie czeka na przelew */
  paid_on?: string
  /** Rekordy pominięte, bo mają już fakturę */
  already_invoiced: number
  /** Projekt, do którego należy faktura (gdy wszystkie pozycje są z jednego) */
  project_id?: string
}

export const sourceIds = (v: unknown): string[] =>
  [...new Set((Array.isArray(v) ? v : String(v ?? '').split(',')).map(String))]
    .filter(s => /^[0-9a-f-]{36}$/i.test(s))
    .slice(0, 100)

export const invoiceItem = (name: string, unit: string, quantity: number, price: number, vat_rate: string) => ({
  name,
  unit,
  quantity,
  unit_price: round2(price),
  vat_rate,
})
