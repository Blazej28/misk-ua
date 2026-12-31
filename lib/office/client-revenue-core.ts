import { cleanNip } from '@/lib/invoicing/validators'
import { shiftMonth } from '@/lib/months'
import { round2 } from '@/lib/utils'

/**
 * Przychód biura od klienta za miesiąc z wystawionych faktur (audyt Product & Billing 22.12.2026, BIL-06).
 * Czyste funkcje (testy: tests/przychod-klienta.test.ts).
 */

export interface RevenueInvoice {
  id: string
  number: string | null
  kind: string
  net_pln: number | string | null
  sale_date: string | null
  issue_date: string
  buyer_nip: string | null
  corrected_invoice_id: string | null
  service_client_id: string | null
  service_months: string[] | null
}

export interface ClientRevenue {
  /** Netto w złotych, razem z korektami. */
  net: number
  /** Jest faktura powiązana z tym miesiącem obsługi (faktura cykliczna albo „Wystaw fakturę” z Fakturowania biura). */
  linked: boolean
  invoices: { id: string; number: string | null; net: number }[]
}

export const isCorrection = (kind: string) => kind.startsWith('KOR')

/**
 * Rozdziela wystawione faktury na klientów i miesiąc:
 *  - faktura powiązana z miesiącami obsługi: po równo na każdy z nich (kwartalna = 1/3 na miesiąc),
 *  - inna faktura dla klienta (po NIP nabywcy): miesiąc daty sprzedaży,
 *  - korekta: tam, gdzie faktura, którą poprawia (także korekta korekty); bez faktury w programie – data sprzedaży.
 */
export function attributeRevenue(
  clients: { id: string; nip: string | null }[],
  invoices: RevenueInvoice[],
  month: string,
): Record<string, ClientRevenue> {
  const ids = new Set(clients.map(c => c.id))
  const byNip = new Map<string, string>()
  for (const c of clients) {
    const nip = cleanNip(c.nip)
    if (nip && !byNip.has(nip)) byNip.set(nip, c.id)
  }
  const placed = new Map<string, { client: string; share: number; linked: boolean }>()
  const corrections = invoices.filter(i => isCorrection(i.kind) && i.corrected_invoice_id)
  for (const i of invoices) {
    if (isCorrection(i.kind) && i.corrected_invoice_id) continue
    if (i.service_client_id && i.service_months?.length) {
      if (ids.has(i.service_client_id) && i.service_months.includes(month))
        placed.set(i.id, { client: i.service_client_id, share: 1 / i.service_months.length, linked: true })
      continue
    }
    const client = byNip.get(cleanNip(i.buyer_nip))
    if (client && (i.sale_date ?? i.issue_date).slice(0, 7) === month)
      placed.set(i.id, { client, share: 1, linked: false })
  }
  for (let left = corrections, before = -1; left.length !== before;) {
    before = left.length
    left = left.filter(k => {
      const parent = placed.get(k.corrected_invoice_id!)
      if (parent) placed.set(k.id, parent)
      return !parent
    })
  }
  const out: Record<string, ClientRevenue> = {}
  for (const i of new Map(invoices.map(x => [x.id, x])).values()) {
    const p = placed.get(i.id)
    if (!p) continue
    const net = (Number(i.net_pln) || 0) * p.share
    const r = (out[p.client] ??= { net: 0, linked: false, invoices: [] })
    r.net += net
    r.linked ||= p.linked
    r.invoices.push({ id: i.id, number: i.number, net: round2(net) })
  }
  for (const r of Object.values(out)) r.net = round2(r.net)
  return out
}

export type RevenueSource = 'invoices' | 'fee'

/**
 * Z czego liczyć marżę: z wystawionych faktur, a gdy faktury za ten miesiąc jeszcze nie ma – z opłaty miesięcznej.
 * Sama drobna faktura (np. jednorazowa usługa) w bieżącym i poprzednim miesiącu nie zastępuje opłaty, bo faktura za
 * obsługę zwykle powstaje dopiero po miesiącu; w starszych miesiącach liczy się już to, co naprawdę zafakturowano.
 */
export function revenueBasis(
  fee: number | null,
  revenue: Pick<ClientRevenue, 'net' | 'linked'> | undefined,
  month: string,
  now: string,
): { amount: number | null; source: RevenueSource | null } {
  if (revenue && (revenue.linked || fee === null || revenue.net >= fee || month < shiftMonth(now, -1)))
    return { amount: revenue.net, source: 'invoices' }
  return fee === null ? { amount: null, source: null } : { amount: fee, source: 'fee' }
}
