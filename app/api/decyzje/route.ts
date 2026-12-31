import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isDecisionArea, type OutcomeKind, type OutcomeSource } from '@/lib/decisions/core'
import { loadDecisionHistory, recordOutcome } from '@/lib/decisions/store'

export const dynamic = 'force-dynamic'

/**
 * GET /api/decyzje?company_id&area[&year]
 * Rejestr decyzji księgowych firmy w obszarze (z korektami i późniejszymi ustaleniami). Tylko księgowa firmy.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const area = sp.get('area')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return apiError(403, 'books_by_accountant')
  if (!isDecisionArea(area)) return NextResponse.json({ error: 'Nieznany obszar księgowości' }, { status: 400 })
  const y = Number(sp.get('year'))
  const year = Number.isInteger(y) && y >= 2020 && y <= 2100 ? y : undefined
  const history = await loadDecisionHistory(createServiceRoleClient(), companyId!, area, year, 200)
  return NextResponse.json({ history }, { headers: { 'Cache-Control': 'no-store' } })
}

const INDEPENDENT_SOURCES: OutcomeSource[] = ['specjalista', 'kontrola_urzedu', 'audyt', 'test_automatyczny']

/**
 * POST { company_id, action: 'outcome', decision_id, kind, description, source?, legal_basis? }
 * Późniejsze ustalenie o decyzji (tylko dopisywanie). Księgowa firmy zgłasza „błąd wykryty po zatwierdzeniu”;
 * potwierdzenie albo zakwestionowanie niezależne (specjalista, kontrola, audyt, test) wpisuje tylko superadmin –
 * zatwierdzenie przez księgową nie jest dowodem poprawności.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return apiError(403, 'books_by_accountant')
  if (body.action !== 'outcome') return apiError(400, 'unknown_action')
  const kind = String(body.kind ?? '') as OutcomeKind
  if (!['blad_po_zatwierdzeniu', 'potwierdzona', 'zakwestionowana'].includes(kind))
    return NextResponse.json({ error: 'Nieznany rodzaj ustalenia' }, { status: 400 })
  const isSuper = g.access.isSuperAdmin && !g.access.previewBy
  let source: OutcomeSource = 'ksiegowa'
  if (kind !== 'blad_po_zatwierdzeniu' || (body.source && body.source !== 'ksiegowa')) {
    if (!isSuper) return NextResponse.json({ error: 'Niezależne ustalenia wpisuje administrator' }, { status: 403 })
    if (!INDEPENDENT_SOURCES.includes(body.source))
      return NextResponse.json({ error: 'Podaj źródło niezależnego ustalenia' }, { status: 400 })
    source = body.source
  }
  const r = await recordOutcome(createServiceRoleClient(), {
    companyId: companyId!,
    decisionId: String(body.decision_id ?? ''),
    kind,
    source,
    description: String(body.description ?? ''),
    legalBasis: typeof body.legal_basis === 'string' ? body.legal_basis : null,
    recordedBy: g.access.user.id,
  })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true })
}
