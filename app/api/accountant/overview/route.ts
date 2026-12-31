import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { narrowPanelScope, requireAccountantPanel } from '@/lib/auth/company-access'
import { companyFormSummary } from '@/lib/tax-forms'
import { currentMonth, monthRange, shiftMonth } from '@/lib/months'
import { countsByCompany, documentsTotal } from '@/lib/office/counters-core'
import { QUEUE_PERMISSION, type QueueKind } from '@/lib/office/queue-core'
import {
  forCompanies,
  loadChangesQueue,
  loadClosedCompanies,
  loadKsefQueue,
  loadTaxQueue,
  panelCompanies,
} from '@/lib/office/queue-server'
import { pendingRegistrations } from '@/lib/zus/registration-data'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayPl } from '@/lib/czuwanie/server'
import { prevMonthIso, round2 } from '@/lib/utils'

const OPEN_DOC_STATUSES = [
  'received',
  'to_verify',
  'ai_processing',
  'ai_recognized',
  'needs_description',
  'needs_approval',
  'unreadable',
] as const

export const dynamic = 'force-dynamic'

type Row = { company_id: string }
const count = <T extends Row>(rows: T[]) => {
  const m = new Map<string, number>()
  for (const r of rows) m.set(r.company_id, (m.get(r.company_id) ?? 0) + 1)
  return m
}

/**
 * GET /api/accountant/overview — Panel księgowej: wszystkie firmy, do których księgowa ma dostęp,
 * z tym, co wymaga uwagi (faktury z KSeF do przejrzenia, zmiany po zamknięciu, miesiąc do zamknięcia,
 * zobowiązania do zapłaty, nowe dokumenty).
 *
 * null zamiast liczby = źródła nie udało się wczytać (albo brak uprawnienia w tej firmie); 0 = sprawdzone zero.
 * Kafelki KSeF, zmian, zamknięcia i podatków liczą te same wiersze co listy /companies/do-zrobienia.
 */
export async function GET() {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const supabase = createServiceRoleClient()
  try {
    const companies = await panelCompanies(u.scope)
    const ids = companies.map(c => c.id)
    const month = prevMonthIso()
    const today = todayPl()
    const docsMonth = currentMonth()
    const { from: dFrom, to: dTo } = monthRange(docsMonth)

    /** Firmy, w których ta osoba ma uprawnienie potrzebne do listy (superadmin: wszystkie). */
    const allowed = async (kind: QueueKind) => {
      const scope = await narrowPanelScope(u.user.id, u.scope && ids, { permission: QUEUE_PERMISSION[kind] })
      return scope ?? ids
    }
    const [ksefIds, financeIds] = await Promise.all([allowed('ksef'), allowed('podatki')])

    /** Awaria jednego źródła nie zeruje licznika i nie chowa pozostałych. */
    const source = async <T>(name: string, load: () => PromiseLike<T>): Promise<T | null> => {
      try {
        return await load()
      } catch (e) {
        console.error(`[accountant/overview] ${name}:`, (e as { code?: string }).code ?? '')
        return null
      }
    }

    const [ksefNew, ksefClarify, changes, closed, taxes, docs, hrDocs, zusBal, zusRegs, monthCounters] =
      await Promise.all([
        source('ksef', () => loadKsefQueue(ksefIds, ['new'])),
        source('ksef do wyjaśnienia', () => loadKsefQueue(ksefIds, ['to_clarify'])),
        source('zmiany', () => loadChangesQueue(financeIds)),
        source('zamkniecia', () => loadClosedCompanies(financeIds, month)),
        source('podatki', () => loadTaxQueue(financeIds, today)),
        // Dokumenty od klientów czekające na księgową (Otrzymany / Do weryfikacji, także stare statusy sprzed BUG-004);
        // dokument powiązany z fakturą z KSeF liczy się w „Faktury z KSeF do przejrzenia”, dubel i plik zbiorczy wcale
        source('dokumenty', () =>
          forCompanies<Row>(ids, (c, from, to) =>
            supabase
              .from('documents')
              .select('id, company_id')
              .in('company_id', c)
              .in('status', [...OPEN_DOC_STATUSES])
              .is('duplicate_of', null)
              .is('ksef_invoice_id', null)
              .or('bundle_status.is.null,bundle_status.neq.parent')
              .order('id')
              .range(from, to),
          ),
        ),
        // ważne pisma z kartotek pracowników (zajęcia komornicze, wypowiedzenia, L4), jeszcze nie załatwione
        source('pisma kadrowe', () =>
          forCompanies<Row>(ids, (c, from, to) =>
            supabase
              .from('attendance_worker_documents')
              .select('id, company_id')
              .in('company_id', c)
              .eq('important', true)
              .is('handled_at', null)
              .order('id')
              .range(from, to),
          ),
        ),
        // ostatni odczyt salda z eZUS (ZUS klientów)
        source('saldo ZUS', () =>
          forCompanies<Row & { arrears: number | string | null }>(ids, (c, from, to) =>
            supabase
              .from('zus_balances')
              .select('id, company_id, arrears')
              .in('company_id', c)
              .order('as_of', { ascending: false })
              .order('created_at', { ascending: false })
              .order('id')
              .range(from, to),
          ),
        ),
        // zgłoszenia ZUA / ZWUA (początek / koniec umów) w tym i poprzednim miesiącu, jeszcze nie pobrane
        source('zgłoszenia ZUS', () =>
          pendingRegistrations(supabase, ids, [shiftMonth(today.slice(0, 7), -1), today.slice(0, 7)]),
        ),
        // Licznik dokumentów w bieżącym miesiącu (jak w Czas pracy → Liczniki dokumentów): faktury sprzedaży i zakupu, inne dokumenty, raporty kasy
        source('liczniki', async () => {
          if (!ids.length) return []
          const r = await supabase.rpc('office_document_counters', { company_ids: ids, d_from: dFrom, d_to: dTo })
          if (r.error) throw r.error
          return (r.data ?? []) as { company_id: string; counter: string; n: number }[]
        }),
      ])

    const zusArrears = new Map<string, number>()
    for (const b of zusBal ?? [])
      if (!zusArrears.has(b.company_id)) zusArrears.set(b.company_id, Number(b.arrears || 0))
    const monthDocs = monthCounters && countsByCompany(ids, monthCounters)
    const seesKsef = new Set(ksefIds)
    const seesFinance = new Set(financeIds)
    /** Licznik firmy: null, gdy źródła nie ma albo osoba nie ma do niego uprawnienia. */
    const counter = (rows: Row[] | null, sees: Set<string> | null = null) => {
      const m = rows && count(rows)
      return (id: string) => (!m || (sees && !sees.has(id)) ? null : (m.get(id) ?? 0))
    }
    const nKsefNew = counter(ksefNew, seesKsef)
    const nKsefClarify = counter(ksefClarify, seesKsef)
    const nChanges = counter(changes, seesFinance)
    const nDocs = counter(docs)
    const nHr = counter(hrDocs)
    const sumLeft = (rows: { left: number }[]) => round2(rows.reduce((s, r) => s + r.left, 0))

    const rows = companies.map(c => {
      const due = taxes && seesFinance.has(c.id) ? taxes.filter(t => t.company_id === c.id) : null
      return {
        id: c.id,
        name: c.name,
        nip: c.nip,
        tax_form: companyFormSummary(c),
        ksef_new: nKsefNew(c.id),
        ksef_to_clarify: nKsefClarify(c.id),
        open_changes: nChanges(c.id),
        new_documents: nDocs(c.id),
        month_documents: monthDocs && documentsTotal(monthDocs[c.id]),
        hr_open: nHr(c.id),
        month_closed: closed && seesFinance.has(c.id) ? closed.has(c.id) : null,
        due_amount: due && sumLeft(due),
        overdue_amount: due && sumLeft(due.filter(t => t.overdue)),
        zus_arrears: zusBal && (zusArrears.get(c.id) ?? 0),
      }
    })
    const debtors = zusBal && [...zusArrears.values()].filter(v => v > 0.005)
    return NextResponse.json(
      {
        month,
        docs_month: docsMonth,
        companies: rows,
        totals: {
          companies: rows.length,
          ksef_new: ksefNew && ksefNew.length,
          ksef_to_clarify: ksefClarify && ksefClarify.length,
          open_changes: changes && changes.length,
          new_documents: docs && docs.length,
          month_documents: monthDocs && rows.reduce((s, r) => s + (r.month_documents ?? 0), 0),
          hr_open: hrDocs && hrDocs.length,
          to_close: closed && financeIds.filter(id => !closed.has(id)).length,
          to_close_of: financeIds.length,
          due_amount: taxes && sumLeft(taxes),
          overdue_amount: taxes && sumLeft(taxes.filter(t => t.overdue)),
          zus_arrears_companies: debtors && debtors.length,
          zus_arrears_amount: debtors && round2(debtors.reduce((s, v) => s + v, 0)),
          zus_registrations_pending: zusRegs && [...zusRegs.values()].reduce((a, n) => a + n, 0),
        },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
