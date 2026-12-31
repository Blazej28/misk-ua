import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { setFlowStatus } from '@/lib/documents/flow-server'
import { isFlowReviewer, isFlowStatus } from '@/lib/documents/flow'
import { FLOW_TEXTS } from '@/lib/documents/flow-texts'

export const dynamic = 'force-dynamic'

const MAX_ITEMS = 200

/**
 * POST /api/documents/status – zmiana statusu dokumentu w przepływie klient → księgowa.
 * body { items: [{ kind: 'document' | 'ksef', id }], status, note? }
 * Księgowa firmy: każdy status (Zaksięgowany przy fakturze z KSeF tylko przez księgowanie na karcie faktury).
 * Klient: odpowiedź na „Wymaga wyjaśnienia” (status to_verify z wyjaśnieniem) i odrzucenie własnego dokumentu.
 * Każda firma sprawdzana osobno – nie da się zmienić dokumentu firmy, do której osoba nie ma dostępu.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    items?: { kind?: string; id?: string }[]
    status?: string
    note?: string
  }
  const status = body.status
  if (!isFlowStatus(status)) return jsonError(400, FLOW_TEXTS.errBadStatus)
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 2000) : null
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, MAX_ITEMS)
  if (!items.length) return jsonError(400, FLOW_TEXTS.errNoItems)
  if (status === 'to_clarify' && !note) return jsonError(400, FLOW_TEXTS.errNoNote)

  const results: { id: string; ok: boolean; error?: string }[] = []
  for (const it of items) {
    const kind = it.kind === 'ksef' ? 'ksef' : 'document'
    const id = String(it.id ?? '')
    const g =
      kind === 'document'
        ? await requireRowCompanyAccess('documents', id, { view: 'documents', ownOnly: true, write: true })
        : await requireRowCompanyAccess('ksef_imported_invoices', id, { view: 'invoices', write: true })
    if (g.error || !g.companyId) {
      results.push({ id, ok: false, error: 'not_found' })
      continue
    }
    const r = await setFlowStatus({
      kind,
      id,
      companyId: g.companyId,
      status,
      note,
      actorId: g.access.user.id,
      reviewer: isFlowReviewer(g.access.role, g.access.isSuperAdmin),
      ownOnly: g.access.ownOnly,
    })
    results.push(r.ok ? { id, ok: true } : { id, ok: false, error: r.error })
  }
  const failed = results.filter(r => !r.ok && r.error !== 'same')
  if (failed.length === results.length) {
    const e = failed[0]?.error
    const msg =
      e === 'only_accountant'
        ? FLOW_TEXTS.onlyAccountant
        : e === 'booked_in_books'
          ? FLOW_TEXTS.bookedOnlyInBooks
          : FLOW_TEXTS.saveError
    return NextResponse.json(
      { error: msg, results },
      { status: e === 'not_found' ? 404 : e === 'save_failed' ? 500 : 403 },
    )
  }
  return NextResponse.json({ ok: true, results, updated: results.filter(r => r.ok).length })
}
