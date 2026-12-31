import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  accountantCompanyIds,
  canAccessCompany,
  jsonError,
  requireAccountantPanel,
  requireCompanyAccess,
} from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { isReviewAccountant } from '@/lib/tax-form-review/access'
import { reviewStats } from '@/lib/tax-form-review/core'
import { ReviewsNotReady, listReviews, runAndSaveReview, setReviewStatus } from '@/lib/tax-form-review/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NOT_READY = 'Historia przeglądu form opodatkowania będzie dostępna po migracji bazy 421.'

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

async function accountantFor(companyId: string | null, write = false) {
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write })
  if (g.error) return g
  if (!isReviewAccountant(g.access))
    return { error: jsonError(403, 'Przegląd formy opodatkowania jest dla księgowej klienta') }
  return g
}

/**
 * GET /api/tax-form-review?companyId=… – historia sprawdzeń jednej firmy.
 * GET /api/tax-form-review – Panel biura: wszyscy klienci księgowej z ostatnim sprawdzeniem i skutecznością MiSKi.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  try {
    if (companyId) {
      const g = await accountantFor(companyId)
      if (g.error) return g.error
      const { rows, ready } = await listReviews([companyId], 100)
      return NextResponse.json({ ready, reviews: rows, notReady: ready ? null : NOT_READY })
    }
    const u = await requireAccountantPanel()
    if (u.error) return u.error
    // tylko firmy, w których osoba jest księgową (bez własnej firmy biura) i ma uprawnienie „Podatki, rozliczenia
    // i JPK” (finance) – jak przy historii jednej firmy (audyt A-03)
    const all = (await accountantCompanyIds(u.user.id)).slice(0, 500)
    const allowed = await Promise.all(all.map(id => canAccessCompany(u.user, id, { permission: 'finance' })))
    const ids = all.filter((_, i) => allowed[i])
    const { data: companies } = await createServiceRoleClient()
      .from('companies')
      .select('id, name, nip, tax_form, legal_form, ryczalt_rate')
      .in('id', ids.slice(0, 500))
      .is('deleted_at', null)
      .order('name')
    const { rows, ready } = await listReviews(ids.slice(0, 500), 3000)
    const latest = new Map<string, (typeof rows)[number]>()
    for (const r of rows) if (!latest.has(r.company_id)) latest.set(r.company_id, r)
    return NextResponse.json(
      {
        ready,
        notReady: ready ? null : NOT_READY,
        companies: (companies ?? []).map(c => ({ ...c, latest: latest.get(c.id) ?? null })),
        // historia wyników: rekomendacje, po których klient zmienił formę
        resolved: rows.filter(r => r.status === 'zmieniona').slice(0, 100),
        stats: reviewStats(rows),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return jsonError(safeErrorStatus(e), safeErrorText(e))
  }
}

/**
 * POST /api/tax-form-review { companyId, revenue?, costs?, social?, ryczaltRate?, ipBoxShare?, aiText? }
 * Księgowa zapisuje sprawdzenie klienta w historii (wyliczenie liczy się od nowa na serwerze).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await accountantFor(companyId, true)
  if (g.error) return g.error
  try {
    const out = await runAndSaveReview({
      companyId: companyId!,
      userId: g.access.user.id,
      source: 'reczne',
      overrides: {
        revenue: num(body.revenue),
        costs: num(body.costs),
        social: num(body.social),
        ryczaltRate: num(body.ryczaltRate),
        ipBoxShare: num(body.ipBoxShare),
      },
      aiText: typeof body.aiText === 'string' ? body.aiText : null,
    })
    if (!out) return apiError(404, 'company_not_found')
    return NextResponse.json({ ok: true, review: out.row })
  } catch (e) {
    if (e instanceof ReviewsNotReady) return jsonError(409, NOT_READY)
    return jsonError(safeErrorStatus(e), safeErrorText(e))
  }
}

/** PATCH /api/tax-form-review { id, companyId, status: 'nowa' | 'przekazana' | 'odrzucona', note? } */
export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await accountantFor(companyId, true)
  if (g.error) return g.error
  const status = body.status
  if (status !== 'nowa' && status !== 'przekazana' && status !== 'odrzucona') return jsonError(400, 'Zły status')
  if (typeof body.id !== 'string') return jsonError(400, 'Brak rekomendacji')
  try {
    const row = await setReviewStatus({
      id: body.id,
      companyId: companyId!,
      status,
      note: typeof body.note === 'string' ? body.note.trim().slice(0, 500) || null : null,
      userId: g.access.user.id,
    })
    if (!row)
      return jsonError(
        409,
        'Tej rekomendacji nie można już zmienić (klient zmienił formę albo jest nowsze sprawdzenie)',
      )
    return NextResponse.json({ ok: true, review: row })
  } catch (e) {
    return jsonError(safeErrorStatus(e), safeErrorText(e))
  }
}
