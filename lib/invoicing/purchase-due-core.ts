import { APP_LOCALE } from '@/lib/country'
import { readInvoiceDoc } from '@/lib/invoice-doc'

/**
 * Faktury zakupowe do zapłaty: czyste funkcje (bez bazy), używane też w przeglądarce.
 * Logika z bazą i KSeF: lib/invoicing/purchase-due.ts.
 */

export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(date + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86_400_000)
}

export const PAYMENT_DUE_DAYS_BEFORE = 7
/** Po terminie przypominamy jeszcze przez tyle dni (starsze zaległości zwykle są już wyjaśnione inaczej). */
export const PAYMENT_DUE_DAYS_OVERDUE = 60
export const PAYMENT_DUE_LINK = '/invoices?tab=purchases&unpaid=1&m=all'

/** Najwcześniejszy termin płatności faktury (FA: Platnosc/TerminPlatnosci/Termin). */
export function extractDueDate(xml: string | null | undefined): string | null {
  const dates = (readInvoiceDoc(xml)?.payment?.dueDates ?? []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
  return dates.length ? dates.sort()[0] : null
}

export interface DueInvoice {
  id: string
  invoice_number: string | null
  seller_name: string | null
  seller_nip: string | null
  gross_amount: number | string | null
  paid_amount?: number | string | null
  currency?: string | null
  due_date: string
}

/** Klucz kontrahenta: NIP, a bez NIP-u nazwa. */
export function sellerKey(inv: { seller_nip?: string | null; seller_name?: string | null }): string {
  const nip = (inv.seller_nip ?? '').replace(/\D/g, '')
  return nip || (inv.seller_name ?? '').trim().toLowerCase() || '—'
}

export function remaining(inv: {
  gross_amount?: number | string | null
  paid_amount?: number | string | null
}): number {
  return Math.max(0, Math.round(((Number(inv.gross_amount) || 0) - (Number(inv.paid_amount) || 0)) * 100) / 100)
}

/** Czy faktura z tym terminem trafia dziś do zestawienia. */
export function isDueSoon(dueDate: string | null | undefined, today: string): boolean {
  if (!dueDate) return false
  const d = daysUntil(dueDate, today)
  return d <= PAYMENT_DUE_DAYS_BEFORE && d >= -PAYMENT_DUE_DAYS_OVERDUE
}

export function whenLabel(dueDate: string, today: string): string {
  const d = daysUntil(dueDate, today)
  if (d === 0) return 'dziś'
  if (d === 1) return 'jutro'
  if (d > 1) return `za ${d} dni`
  if (d === -1) return 'wczoraj, po terminie'
  return `${-d} dni po terminie`
}

const money = (n: number, cur = 'UAH') =>
  `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur === 'UAH' ? 'грн' : cur}`
const fmtDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`

export interface SellerGroup<T extends DueInvoice = DueInvoice> {
  key: string
  name: string
  nip: string | null
  invoices: T[]
  total: number
  earliest: string
}

/** Grupy według kontrahenta (alfabetycznie), w grupie faktury od najbliższego terminu. */
export function groupBySeller<T extends DueInvoice>(invoices: T[]): SellerGroup<T>[] {
  const map = new Map<string, SellerGroup<T>>()
  for (const inv of invoices) {
    const key = sellerKey(inv)
    let g = map.get(key)
    if (!g) {
      g = {
        key,
        name: inv.seller_name?.trim() || inv.seller_nip || 'Nieznany kontrahent',
        nip: inv.seller_nip ?? null,
        invoices: [],
        total: 0,
        earliest: inv.due_date,
      }
      map.set(key, g)
    }
    g.invoices.push(inv)
    g.total = Math.round((g.total + remaining(inv)) * 100) / 100
    if (inv.due_date < g.earliest) g.earliest = inv.due_date
  }
  const groups = [...map.values()]
  for (const g of groups) g.invoices.sort((a, b) => a.due_date.localeCompare(b.due_date))
  return groups.sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

/** Treść dziennego zestawienia dla jednej firmy. */
export function digestMessage(invoices: DueInvoice[], today: string) {
  const groups = groupBySeller(invoices)
  const total = Math.round(invoices.reduce((s, i) => s + remaining(i), 0) * 100) / 100
  const overdue = invoices.filter(i => daysUntil(i.due_date, today) < 0).length
  const n = invoices.length
  const word =
    n === 1 ? 'faktura' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'faktury' : 'faktur'
  const title = `Do zapłaty: ${n} ${word}, ${money(total)}${overdue ? ` (po terminie: ${overdue})` : ''}`
  const lines = groups.map(g => {
    const items = g.invoices
      .map(
        i =>
          `${i.invoice_number ?? 'bez numeru'} ${money(remaining(i), i.currency ?? 'UAH')}, termin ${fmtDate(i.due_date)} (${whenLabel(i.due_date, today)})`,
      )
      .join('; ')
    return `${g.name}: ${items}`
  })
  const body = `${lines.join('\n')}\nPo zapłacie oznacz fakturę jako zapłaconą, a przypomnienie zniknie.`
  return { title, body, total, overdue, count: n, sellers: groups.length }
}
