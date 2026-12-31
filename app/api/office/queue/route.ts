import { NextRequest, NextResponse } from 'next/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { isQueueKind, QUEUE_PERMISSION, type QueueKind } from '@/lib/office/queue-core'
import {
  loadChangesQueue,
  loadClosedCompanies,
  loadKsefQueue,
  loadTaxQueue,
  panelCompanies,
} from '@/lib/office/queue-server'
import { todayPl } from '@/lib/czuwanie/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { prevMonthIso, round2 } from '@/lib/utils'

export const dynamic = 'force-dynamic'

/** Tyle wierszy wysyłamy na ekran; `count` to zawsze pełna liczba */
const ROWS_MAX = 500

type QueueRow = { id: string; company_id: string; left?: number }

async function rowsOf(kind: QueueKind, ids: string[], month: string): Promise<QueueRow[]> {
  switch (kind) {
    case 'ksef':
      return loadKsefQueue(ids, ['new'])
    case 'zmiany':
      return loadChangesQueue(ids)
    case 'zamkniecie': {
      const closed = await loadClosedCompanies(ids, month)
      return ids.filter(id => !closed.has(id)).map(id => ({ id, company_id: id }))
    }
    case 'podatki':
      return loadTaxQueue(ids, todayPl())
  }
}

/**
 * GET /api/office/queue?kind=ksef|zmiany|zamkniecie|podatki — sprawy wszystkich klientów pod kafelkiem Panelu
 * księgowej (/companies/do-zrobienia). Te same wiersze co licznik w /api/accountant/overview; awaria = błąd, nie 0.
 */
export async function GET(request: NextRequest) {
  const kind = request.nextUrl.searchParams.get('kind')
  if (!isQueueKind(kind)) return NextResponse.json({ error: 'Nieznana lista' }, { status: 400 })
  const u = await requireAccountantPanel({ permission: QUEUE_PERMISSION[kind] })
  if (u.error) return u.error
  try {
    const companies = await panelCompanies(u.scope)
    const month = prevMonthIso()
    const rows = await rowsOf(
      kind,
      companies.map(c => c.id),
      month,
    )
    return NextResponse.json(
      {
        kind,
        month,
        count: rows.length,
        amount: kind === 'podatki' ? round2(rows.reduce((s, r) => s + (r.left ?? 0), 0)) : null,
        companies: companies.map(({ id, name, nip }) => ({ id, name, nip })),
        rows: rows.slice(0, ROWS_MAX),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
