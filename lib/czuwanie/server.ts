import { createServiceRoleClient } from '@/lib/supabase/server'
import { APP_TIME_ZONE } from '@/lib/country'
import { detectAlerts, LOOKBACK, shiftMonth, type CzuwanieAlert, type CzuwanieDoc } from './core'

type Db = ReturnType<typeof createServiceRoleClient>

const PAGE = 1000
const MAX_ROWS = 30_000

async function pages<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const out: T[] = []
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1)
    if (error || !data) break
    out.push(...data)
    if (data.length < PAGE) break
  }
  return out
}

const monthEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

type SaleRow = {
  company_id: string
  buyer_nip: string | null
  buyer_name: string | null
  issue_date: string
  kind: string
  gross_pln: number | null
  ksef_number: string | null
  id: string
}
type KsefRow = {
  id: string
  origin: string | null
  company_id: string
  subject_type: string
  buyer_nip: string | null
  buyer_name: string | null
  issue_date: string | null
  gross_pln: number | null
  ksef_number: string | null
  misk_sales_invoice_id: string | null
  photo_review_status: string | null
}

/** Faktury firm z miesiąca `month` i LOOKBACK miesięcy wcześniej, pogrupowane po firmie. */
export async function loadCzuwanieDocs(db: Db, companyIds: string[], month: string) {
  const from = `${shiftMonth(month, -LOOKBACK)}-01`
  const to = monthEnd(month)
  const byCompany = new Map<string, CzuwanieDoc[]>()
  const push = (cid: string, d: CzuwanieDoc) => {
    const list = byCompany.get(cid) ?? []
    list.push(d)
    byCompany.set(cid, list)
  }
  for (let i = 0; i < companyIds.length; i += 50) {
    const ids = companyIds.slice(i, i + 50)
    const sales = await pages<SaleRow>((a, b) =>
      db
        .from('sales_invoices')
        .select('id, company_id, buyer_nip, buyer_name, issue_date, kind, gross_pln, ksef_number')
        .in('company_id', ids)
        .eq('status', 'issued')
        .in('kind', ['VAT', 'ZAL', 'ROZ', 'UPR'])
        .gte('issue_date', from)
        .lte('issue_date', to)
        .order('id')
        .range(a, b),
    )
    const ksef = await pages<KsefRow>((a, b) =>
      db
        .from('ksef_imported_invoices')
        .select(
          'id, origin, company_id, subject_type, buyer_nip, buyer_name, issue_date, gross_pln, ksef_number, misk_sales_invoice_id, photo_review_status',
        )
        .in('company_id', ids)
        .eq('subject_type', 'Subject1')
        .not('review_status', 'in', '(rejected,hidden)')
        .gte('issue_date', from)
        .lte('issue_date', to)
        .order('id')
        .range(a, b),
    )
    const ownIds = new Set(sales.map(s => s.id))
    const ownKsef = new Set(sales.map(s => s.ksef_number).filter(Boolean) as string[])
    for (const s of sales)
      push(s.company_id, {
        kind: 'sale',
        nip: s.buyer_nip,
        name: s.buyer_name || 'odbiorca bez nazwy',
        date: s.issue_date,
        gross: Number(s.gross_pln) || 0,
        // zaliczkowych i końcowych nie proponujemy do powtórzenia
        ref: s.kind === 'VAT' ? { id: s.id, source: 'app' } : undefined,
      })
    for (const k of ksef) {
      if (!k.issue_date || k.photo_review_status === 'pending') continue
      if (k.subject_type === 'Subject1') {
        // sprzedaż wystawiona w aplikacji wraca z KSeF – liczymy ją raz
        if (
          (k.misk_sales_invoice_id && ownIds.has(k.misk_sales_invoice_id)) ||
          (k.ksef_number && ownKsef.has(k.ksef_number))
        )
          continue
        push(k.company_id, {
          kind: 'sale',
          nip: k.buyer_nip,
          name: k.buyer_name || 'odbiorca bez nazwy',
          date: k.issue_date,
          gross: Number(k.gross_pln) || 0,
          // kopia powstaje z pliku KSeF, więc faktury ze zdjęcia nie da się skopiować
          ref: k.origin === 'ksef' && k.ksef_number ? { id: k.id, source: 'ksef' } : undefined,
        })
      }
      // faktury zakupowe (Subject2/3) pomijamy: brak faktury kosztowej nie jest alarmem
    }
  }
  return byCompany
}

/** Wyciszone alerty: klucze „kind|key” na dany miesiąc albo na stałe. */
export async function loadDismissed(db: Db, companyIds: string[], month: string) {
  const out = new Map<string, Set<string>>()
  for (let i = 0; i < companyIds.length; i += 200) {
    const { data } = await db
      .from('czuwanie_dismissed')
      .select('company_id, kind, counterparty_key, month')
      .in('company_id', companyIds.slice(i, i + 200))
      .in('month', [month, '*'])
    for (const r of (data ?? []) as { company_id: string; kind: string; counterparty_key: string }[]) {
      const set = out.get(r.company_id) ?? new Set<string>()
      set.add(`${r.kind}|${r.counterparty_key}`)
      out.set(r.company_id, set)
    }
  }
  return out
}

export async function czuwanieAlerts(
  db: Db,
  companyIds: string[],
  month: string,
  today: string,
): Promise<Map<string, CzuwanieAlert[]>> {
  const [docs, dismissed] = await Promise.all([
    loadCzuwanieDocs(db, companyIds, month),
    loadDismissed(db, companyIds, month),
  ])
  const out = new Map<string, CzuwanieAlert[]>()
  for (const id of companyIds) {
    const alerts = detectAlerts(docs.get(id) ?? [], month, today, dismissed.get(id))
    if (alerts.length) out.set(id, alerts)
  }
  return out
}

/** Dzisiejsza data w strefie kraju aplikacji (RRRR-MM-DD). */
export const todayPl = () => new Date().toLocaleDateString('sv-SE', { timeZone: APP_TIME_ZONE })

/** Domyślny miesiąc dla księgowej: do 20. dnia poprzedni (księgowa go zamyka), potem bieżący. */
export function defaultCzuwanieMonth(today: string): string {
  const m = today.slice(0, 7)
  return Number(today.slice(8, 10)) <= 20 ? shiftMonth(m, -1) : m
}
