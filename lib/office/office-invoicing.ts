import { leftToPay } from '@/lib/invoicing/due'

/**
 * Panel biura → „Fakturowanie biura”: faktury firmy biura pogrupowane po klientach (NIP nabywcy)
 * i faktury cykliczne za obsługę. Czyste funkcje (testy: tests/office-invoicing.test.ts).
 */

export interface OfficeInvoiceRow {
  id: string
  number: string | null
  status: string
  issue_date: string | null
  due_date: string | null
  buyer_nip: string | null
  buyer_name: string | null
  gross_total: number | string | null
  corrections_total?: number | string | null
  paid_amount: number | string | null
  payment_status: string | null
  currency: string | null
}

export interface OfficeSchedule {
  id: string
  buyer_company_id: string
  name: string | null
  frequency: string
  next_run: string | null
  active: boolean
  auto_issue: boolean
  generated_count: number | null
}

export interface OfficeClientInvoicing {
  id: string
  name: string
  nip: string | null
  schedules: Omit<OfficeSchedule, 'buyer_company_id'>[]
  invoices: {
    id: string
    number: string | null
    status: string
    issue_date: string | null
    due_date: string | null
    gross: number
    left: number
    currency: string
  }[]
  year_count: number
  year_gross: number
  unpaid: number
  overdue: number
}

/** Tylko cyfry NIP (bez kreski, spacji i prefiksu kraju). */
export const nipKey = (nip: string | null | undefined) => (nip ?? '').replace(/\D/g, '')

const num = (v: unknown) => Number(v) || 0
const round = (v: number) => Math.round(v * 100) / 100

export function groupOfficeInvoices(
  clients: { id: string; name: string; nip: string | null }[],
  invoices: OfficeInvoiceRow[],
  schedules: OfficeSchedule[],
  yearStart: string,
  today: string = new Date().toISOString().slice(0, 10),
  perClient = 5,
): OfficeClientInvoicing[] {
  const byNip = new Map<string, OfficeInvoiceRow[]>()
  for (const inv of invoices) {
    const k = nipKey(inv.buyer_nip)
    if (!k) continue
    const list = byNip.get(k) ?? []
    list.push(inv)
    byNip.set(k, list)
  }
  return clients
    .map(c => {
      const list = (nipKey(c.nip) ? byNip.get(nipKey(c.nip)) : undefined) ?? []
      const issued = list.filter(i => i.status !== 'draft' && i.status !== 'cancelled')
      const mapped = list.map(i => {
        const gross = num(i.gross_total)
        const left = i.status === 'draft' || i.payment_status === 'paid' ? 0 : Math.max(0, leftToPay(i))
        return {
          id: i.id,
          number: i.number,
          status: i.status,
          issue_date: i.issue_date,
          due_date: i.due_date,
          gross,
          left,
          currency: i.currency || 'UAH',
        }
      })
      const issuedMapped = mapped.filter(i => i.status !== 'draft' && i.status !== 'cancelled')
      const thisYear = issued.filter(i => (i.issue_date ?? '') >= yearStart)
      return {
        id: c.id,
        name: c.name,
        nip: c.nip,
        schedules: schedules
          .filter(s => s.buyer_company_id === c.id)
          .map(({ buyer_company_id: _b, ...s }) => s)
          .sort((a, b) => Number(b.active) - Number(a.active) || (a.next_run ?? '').localeCompare(b.next_run ?? '')),
        invoices: mapped.slice(0, perClient),
        year_count: thisYear.length,
        year_gross: round(thisYear.reduce((s, i) => s + num(i.gross_total), 0)),
        unpaid: round(issuedMapped.reduce((s, i) => s + i.left, 0)),
        overdue: round(
          issuedMapped.filter(i => i.left > 0 && i.due_date && i.due_date < today).reduce((s, i) => s + i.left, 0),
        ),
      }
    })
    .sort((a, b) => b.unpaid - a.unpaid || a.name.localeCompare(b.name, 'pl'))
}
