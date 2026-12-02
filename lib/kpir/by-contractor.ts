/**
 * Ewidencja przychodów / KPiR → widok „Wg kontrahenta”: przychód (kol. 7+8) zgrupowany po kontrahencie
 * (NIP, a bez NIP po nazwie), z rozbiciem na miesiące wybranego okresu. Sprzedaż z kasy to jedna grupa.
 */
import type { KpirRow } from './book'

export const CASH_KEY = 'kasa'

export interface ContractorRevenue {
  key: string
  name: string
  nip: string | null
  count: number
  months: Record<number, number>
  total: number
}

const r2 = (v: number) => Math.round(v * 100) / 100

export function contractorKey(row: Pick<KpirRow, 'nip' | 'name' | 'source'>): string {
  if (row.source === 'kasa') return CASH_KEY
  const nip = (row.nip ?? '').replace(/\D/g, '')
  if (nip) return `nip:${nip}`
  return `name:${(row.name ?? '').trim().toLowerCase().replace(/\s+/g, ' ')}`
}

export function groupRevenueByContractor(rows: KpirRow[], from = 1, to = 12): ContractorRevenue[] {
  const map = new Map<string, ContractorRevenue>()
  for (const r of rows) {
    if (r.excluded) continue
    const m = Number(r.date.slice(5, 7))
    if (m < from || m > to) continue
    const amount = (r.k7 || 0) + (r.k8 || 0)
    if (!amount) continue
    const key = contractorKey(r)
    let g = map.get(key)
    if (!g) {
      g = {
        key,
        name: key === CASH_KEY ? 'Sprzedaż z kasy (osoby prywatne)' : r.name?.trim() || '—',
        nip: key.startsWith('nip:') ? key.slice(4) : null,
        count: 0,
        months: {},
        total: 0,
      }
      map.set(key, g)
    }
    g.count++
    g.months[m] = r2((g.months[m] ?? 0) + amount)
    g.total = r2(g.total + amount)
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'pl'))
}
