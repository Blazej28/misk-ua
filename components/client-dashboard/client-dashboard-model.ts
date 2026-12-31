import { TAX_TYPE_LABELS } from '@/lib/types'
import { APP_LOCALE } from '@/lib/country'
import { type JDGMonthStatus } from '@/lib/types'
import { CHECKLIST_DONE_STATUSES } from '@/lib/client/month-confirm-core'

/** Pulpit klienta: typy podsumowania miesiąca, grupy podatków, formatowanie (bez Reacta). */

export type TaxRow = {
  id: string
  tax_type: string
  amount: number
  due_date: string
  status: 'pending' | 'paid' | 'overdue' | 'partially_paid'
  paid_amount: number | null
  account_number?: string | null
  notes?: string | null
}

export type DueRow = TaxRow & { month: string; client_paid_at?: string | null }

export type MonthSummary = {
  month: string
  checklist: {
    id: string
    month_status: JDGMonthStatus
    client_confirmed_complete: boolean | null
  } | null
  items: { id: string; name: string; category: string; status: string }[]
  taxes: TaxRow[]
  due?: DueRow[]
  /** Szacunek PIT-4 i ZUS z list płac w Kadrach, dopóki księgowa nie prześle kwoty */
  estimates?: { id: string; tax_type: string; month: string; amount: number; due_date: string; lists: string[] }[]
  sales: {
    /** Faktury wystawione wg daty sprzedaży; szkice osobno */
    issued: number
    drafts: number
    net: number
    vat: number
    gross: number
    recent: {
      id: string
      number: string | null
      status: string
      issue_date: string
      buyer_name: string | null
      gross_total: number
      currency: string
      source: 'app' | 'ksef'
    }[]
    /** Sprzedaż z kasy fiskalnej w tym miesiącu (wliczona w net / vat / gross) */
    cash?: { reports: number; receipts: number; net: number; vat: number; gross: number; toVerify: number }
    list?: {
      id: string
      number: string | null
      status: string
      issue_date: string
      sale_date?: string | null
      buyer_name: string | null
      net: number
      vat: number
      gross_total: number
      gross_pln?: number
      currency: string
      source: 'app' | 'ksef'
      payment_status?: string | null
    }[]
    /** Faktury do VAT należnego – wg daty obowiązku podatkowego VAT (zwykle data sprzedaży) */
    vatList?: {
      id: string
      number: string | null
      status: string
      issue_date: string
      sale_date?: string | null
      buyer_name: string | null
      net: number
      vat: number
      gross_total: number
      gross_pln?: number
      currency: string
      source: 'app' | 'ksef'
      payment_status?: string | null
    }[]
    /** Okno „Sprzedaż” → „Wg daty wystawienia” */
    issueDrafts: number
    issueList?: {
      id: string
      number: string | null
      status: string
      issue_date: string
      sale_date?: string | null
      buyer_name: string | null
      net: number
      vat: number
      gross_total: number
      gross_pln?: number
      currency: string
      source: 'app' | 'ksef'
      payment_status?: string | null
    }[]
    /** Data VAT należnego użyta w szacunku */
    vatBasis?: SaleBasis
    /** Podsumowanie faktur (bez wersji roboczych) wg daty sprzedaży i wg daty wystawienia */
    totals: Record<SaleBasis, { count: number; net: number; vat: number; gross: number }>
  }
  /** tax = zaliczka za miesiąc (podatek od początku roku minus zaliczki za poprzednie miesiące) */
  incomeTax?: {
    label: string
    rate: number
    base: 'income' | 'revenue' | 'none'
    note: string | null
    missing?: boolean
    revenue: number
    costs: number
    income: number
    tax: number
    vatPayer: boolean
    /** wypłaty oszacowane ze składek ZUS, gdy nie ma listy płac */
    payrollEstimate?: number
    /** CIT za ten miesiąc od księgowej */
    fromAccountant?: number | null
    /** since = pierwszy miesiąc po ostatniej zaliczce od księgowej (RRRR-MM) */
    ytd?: { revenue: number; costs: number; income: number; tax: number; paidBefore: number; since?: string }
  } | null
  purchases: {
    count: number
    net: number
    vat: number
    gross: number
    recent: {
      id: string
      invoice_number: string | null
      issue_date: string
      seller_name: string | null
      gross_amount: number
      currency: string
    }[]
    list?: {
      id: string
      invoice_number: string | null
      issue_date: string
      seller_name: string | null
      net: number
      vat: number
      gross_amount: number
      gross_pln?: number
      currency: string
      origin: 'ksef' | 'photo' | 'misk'
      payment_status?: string | null
    }[]
    /** Faktury z VAT naliczonym do odliczenia w tym miesiącu (wg daty otrzymania / księgowania) */
    vatList?: {
      id: string
      invoice_number: string | null
      issue_date: string
      seller_name: string | null
      net: number
      vat: number
      gross_amount: number
      gross_pln?: number
      currency: string
      origin: 'ksef' | 'photo' | 'misk'
      payment_status?: string | null
    }[]
  }
}

export type TaxGroup = 'zus' | 'vat' | 'pit'

/** Okno „Sprzedaż”: miesiąc wg daty sprzedaży albo daty wystawienia (wybór zapamiętany w przeglądarce) */
export type SaleBasis = 'sale' | 'issue'
export const SALE_BASIS_KEY = 'misk.client.salesBasis'

export const TAX_GROUPS: { key: TaxGroup; label: string; types: string[] }[] = [
  { key: 'zus', label: 'ЄСВ', types: ['ZUS', 'ZUS_SPOLKA'] },
  { key: 'vat', label: 'ПДВ', types: ['VAT'] },
  { key: 'pit', label: 'Податок на дохід', types: ['PIT', 'PIT4', 'CIT'] },
]

/** Czcionka nazwy firmy w nagłówku: im dłuższa nazwa, tym mniejsza, żeby zmieściła się w jednej linii. */
export function companyTitleSize(name: string): string {
  if (name.length <= 26) return 'text-xl sm:text-2xl'
  if (name.length <= 40) return 'text-lg sm:text-xl'
  return 'text-base sm:text-lg'
}

export const DONE_ITEM = CHECKLIST_DONE_STATUSES

export const STATUS_TONE: Partial<Record<JDGMonthStatus, string>> = {
  dokumenty_niekompletne: 'bg-amber-100 text-amber-800',
  oczekuje_na_klienta: 'bg-amber-100 text-amber-800',
  dokumenty_przyjete: 'bg-sky-100 text-sky-800',
  gotowe_do_ksiegowania: 'bg-sky-100 text-sky-800',
  w_trakcie_ksiegowania: 'bg-indigo-100 text-indigo-800',
  rozliczenie_gotowe: 'bg-emerald-100 text-emerald-800',
  podatki_do_zaplaty: 'bg-orange-100 text-orange-800',
  miesiac_zamkniety: 'bg-emerald-100 text-emerald-800',
}

export const pln = (v: number, currency = 'UAH') =>
  (Number(v) || 0).toLocaleString(APP_LOCALE, { style: 'currency', currency })

export const plDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString(APP_LOCALE) : '-')

export const DUE_LABEL: Record<string, string> = TAX_TYPE_LABELS
// Kafelek liczb miesiąca na pulpicie: klik rozwija listę faktur pod kafelkami
export const TILE =
  'rounded-xl bg-white/[0.06] px-4 py-3 text-left ring-1 ring-white/10 transition-colors hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50'
export const TILE_ON = 'bg-white/[0.12] ring-white/30'

export const left = (r: TaxRow) => Math.round((Number(r.amount) - Number(r.paid_amount || 0)) * 100) / 100
