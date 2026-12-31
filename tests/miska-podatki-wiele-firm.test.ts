import { IS_UA } from '@/lib/country'
import { describe, it, expect, vi } from 'vitest'

/**
 * (audyt TER, 16.12.2026): „Ile ZUS do zapłaty we wszystkich firmach?” u księgowej z wieloma klientami.
 * Atrapa PostgREST z limitem max-rows = 1000 (jak Supabase): `.limit(3000)` i tak oddaje najwyżej 1000 wierszy.
 * Przed poprawką zapytanie sortowane od najstarszego terminu gubiło najnowsze rozliczenia i MiSKa pisała
 * „nic nie czeka na zapłatę” przy każdym kliencie. Oczekiwanie policzone ręcznie: 10 firm × 1000,00 zł = 10 000,00 zł.
 */
const MAX_ROWS = 1000
let TABLE: Record<string, unknown>[] = []
function fakeQuery() {
  let rows = [...TABLE]
  let lim = Infinity
  let rng: [number, number] | null = null
  const sorts: [string, number][] = []
  const q: Record<string, unknown> = {
    select: () => q,
    in: (c: string, v: unknown[]) => ((rows = rows.filter(r => v.includes(r[c]))), q),
    gte: (c: string, v: string) => ((rows = rows.filter(r => String(r[c]) >= v)), q),
    lte: (c: string, v: string) => ((rows = rows.filter(r => String(r[c]) <= v)), q),
    order: (c: string, o?: { ascending?: boolean }) => (sorts.push([c, o?.ascending === false ? -1 : 1]), q),
    limit: (n: number) => ((lim = n), q),
    range: (a: number, b: number) => ((rng = [a, b]), q),
    then: (res: (v: unknown) => void) => {
      const sorted = [...rows].sort((a, b) => {
        for (const [c, d] of sorts) {
          const x = String(a[c]).localeCompare(String(b[c])) * d
          if (x) return x
        }
        return 0
      })
      const page = rng ? sorted.slice(rng[0], rng[1] + 1) : sorted.slice(0, lim)
      return Promise.resolve({ data: page.slice(0, MAX_ROWS), error: null }).then(res)
    },
  }
  return q
}
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: () => fakeQuery() }) }))

import { answerTaxQuestion } from '@/lib/si-msk/tax-answer'

const pad = (n: number) => String(n).padStart(2, '0')
function addM(ym: string, d: number) {
  const [y, m] = ym.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + d, 1))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`
}

function seed(n: number) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(new Date())
  const last = addM(today.slice(0, 7), -1)
  TABLE = []
  let id = 0
  const companies = Array.from({ length: n }, (_, i) => ({
    id: `c${pad(i)}`,
    name: `Klient ${i}`,
    role: 'accountant',
    permissions: ['finance'],
  }))
  for (const c of companies)
    for (let k = 0; k < 25; k++) {
      const month = addM(last, -k)
      for (const t of ['VAT', 'ZUS', 'PIT', 'PIT4', 'FEE']) {
        const open = k === 0 && t === 'ZUS'
        TABLE.push({
          id: `r${String(id++).padStart(6, '0')}`,
          company_id: c.id,
          tax_type: t,
          month,
          amount: open ? 1000 : 100,
          paid_amount: open ? 0 : 100,
          due_date: `${addM(month, 1)}-20`,
          status: open ? 'pending' : 'paid',
          approved: true,
          sent_at: '2026-01-01T00:00:00Z',
        })
      }
    }
  return companies
}

describe('MiSKa: podatki i składki wielu firm – wszystkie strony wyników', () => {
  it.skipIf(IS_UA)(
    '10 firm × 25 miesięcy × 5 rodzajów (1250 wierszy): ZUS za ostatni miesiąc każdej firmy, suma 10 000,00 zł',
    async () => {
      const companies = seed(10)
      const res = await answerTaxQuestion({
        question: 'Ile ZUS do zapłaty we wszystkich firmach?',
        channel: 'app',
        companies,
        currentCompanyId: 'c00',
      })
      expect(res!.text).not.toMatch(/nic nie czeka/i)
      expect(res!.text.match(/1[\s ]?000,00 zł, termin/g)?.length).toBe(10)
      expect(res!.text).toMatch(/Suma do zapłaty we wszystkich firmach \(10\): 10[\s ]?000,00 zł/)
    },
  )
  it.skipIf(IS_UA)('1 firma (125 wierszy) – bez zmian: 1000,00 zł', async () => {
    const companies = seed(1)
    const res = await answerTaxQuestion({ question: 'Ile ZUS?', channel: 'app', companies, currentCompanyId: 'c00' })
    expect(res!.text).toMatch(/1[\s ]?000,00 zł, termin/)
  })
})
