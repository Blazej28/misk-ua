import { APP_LOCALE } from '@/lib/country'

/**
 * Kwoty faktur zakupowych w obcej walucie na ekranie (czyste funkcje, także w przeglądarce).
 * Faktura trzyma kwoty w walucie oryginału (net_amount / gross_amount), a baza liczy sama
 * równowartość w złotych po kursie NBP (net_pln / vat_pln / gross_pln, kolumny generowane).
 * Na ekranie nie wolno dopisywać „zł” do kwoty w USD / EUR – pokazujemy walutę faktury
 * i pod spodem przeliczenie na złote.
 */

export interface FxInvoice {
  currency?: string | null
  net_amount?: number | string | null
  vat_amount?: number | string | null
  gross_amount?: number | string | null
  net_pln?: number | string | null
  vat_pln?: number | string | null
  gross_pln?: number | string | null
  exchange_rate?: number | string | null
  exchange_rate_date?: string | null
}

const num = (v: number | string | null | undefined) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Kod waluty faktury (pusta / brak = PLN). */
export function invoiceCurrency(inv: { currency?: string | null }): string {
  const c = (inv.currency ?? '').trim().toUpperCase()
  return c || 'PLN'
}

export function isForeignCurrency(inv: { currency?: string | null }): boolean {
  return invoiceCurrency(inv) !== 'PLN'
}

/** „zł” dla PLN, w innym wypadku kod waluty (USD, EUR…). */
export function currencyLabel(cur: string | null | undefined): string {
  const c = (cur ?? '').trim().toUpperCase()
  return !c || c === 'PLN' ? 'zł' : c
}

export function fmtAmount(v: number | string | null | undefined): string {
  return num(v).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** Kwota z walutą faktury, np. „63,35 USD” albo „120,00 zł”. */
export function fmtInCurrency(v: number | string | null | undefined, cur: string | null | undefined): string {
  return `${fmtAmount(v)} ${currencyLabel(cur)}`
}

/** Kurs NBP faktury w obcej walucie (null, gdy jeszcze go nie ma). */
export function invoiceRate(inv: FxInvoice): number | null {
  if (!isForeignCurrency(inv)) return 1
  const r = Number(inv.exchange_rate)
  return Number.isFinite(r) && r > 0 ? r : null
}

/**
 * Równowartość w złotych: kolumna *_pln z bazy, a bez niej kwota × kurs.
 * null = obca waluta bez kursu (nie wolno wtedy udawać, że to złotówki).
 */
export function plnOf(inv: FxInvoice, field: 'net' | 'vat' | 'gross' = 'gross'): number | null {
  const orig = inv[`${field}_amount` as const]
  if (!isForeignCurrency(inv)) return num(orig)
  const rate = invoiceRate(inv)
  if (rate == null) return null
  const pln = inv[`${field}_pln` as const]
  if (pln != null && pln !== '') return num(pln)
  return Math.round(num(orig) * rate * 100) / 100
}

/** Kwota w walucie faktury przeliczona na złote po kursie faktury (np. pozostało do zapłaty). */
export function toPln(amount: number, inv: FxInvoice): number | null {
  const rate = invoiceRate(inv)
  if (rate == null) return null
  return Math.round(amount * rate * 100) / 100
}

/** Krótki opis przeliczenia, np. „= 261,79 zł (kurs NBP 4,1325 z 11.12.2026)”. */
export function plnNote(inv: FxInvoice, field: 'net' | 'vat' | 'gross' = 'gross'): string | null {
  if (!isForeignCurrency(inv)) return null
  const pln = plnOf(inv, field)
  if (pln == null) return 'brak kursu NBP – kwota w złotych po pobraniu kursu'
  const rate = invoiceRate(inv)
  const d = inv.exchange_rate_date
  const when = d ? ` z ${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : ''
  return `= ${fmtAmount(pln)} zł (kurs NBP ${(rate ?? 0).toLocaleString(APP_LOCALE, { maximumFractionDigits: 6 })}${when})`
}
