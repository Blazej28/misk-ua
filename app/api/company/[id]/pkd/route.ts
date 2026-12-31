import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { refreshCompanyPkd, type PkdCode } from '@/lib/registry/pkd'
import { ensureIndustryCategories } from '@/lib/invoicing/categories'
import { lastPkdCheck, runPkdCheck } from '@/lib/pkd-check'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 90

/** GET /api/company/[id]/pkd — kody PKD firmy (z CEIDG/KRS) i ostatnie sprawdzenie usług przez AI. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireCompanyAccess(id)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data: c, error } = await supabase
    .from('companies')
    .select('pkd_main, pkd_codes, pkd_source, pkd_updated_at')
    .eq('id', id)
    .maybeSingle()
  if (error) {
    if (/pkd_codes|column/i.test(safeErrorText(error.message)))
      return NextResponse.json({ ready: false, codes: [], lastCheck: null })
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  }
  return NextResponse.json(
    {
      ready: true,
      pkdMain: c?.pkd_main ?? null,
      codes: (c?.pkd_codes ?? []) as PkdCode[],
      source: c?.pkd_source ?? null,
      updatedAt: c?.pkd_updated_at ?? null,
      lastCheck: await lastPkdCheck(id),
      canCheck: isAccountantFor(g.access) || g.access.permissions.includes('finance'),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST /api/company/[id]/pkd { action: 'refresh' } — pobiera wszystkie PKD z CEIDG / KRS i uzupełnia główne PKD.
 * POST /api/company/[id]/pkd { action: 'check' } — AI sprawdza, czy usługi z faktur sprzedaży mieszczą się w PKD.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireCompanyAccess(id, { write: true })
  if (g.error) return g.error
  const body = await request.json().catch(() => ({}))
  const accountant = isAccountantFor(g.access)
  if (body.action === 'refresh') {
    if (!accountant && !g.access.permissions.includes('team')) {
      return NextResponse.json({ error: 'Nie masz uprawnień do zmiany danych firmy' }, { status: 403 })
    }
    const r = await refreshCompanyPkd(id)
    if (r.saved) await ensureIndustryCategories(id).catch(() => undefined)
    if (!r.saved) return NextResponse.json({ error: r.error ?? 'Nie udało się pobrać PKD' }, { status: 502 })
    return NextResponse.json({
      success: true,
      codes: r.codes,
      source: r.source,
      pkdMain: r.codes.find(c => c.main)?.code ?? null,
    })
  }
  if (body.action === 'check') {
    if (!accountant && !g.access.permissions.includes('finance')) {
      return NextResponse.json({ error: 'Sprawdzenie PKD uruchamia księgowa' }, { status: 403 })
    }
    const r = await runPkdCheck(id, { trigger: 'manual', userId: g.access.user.id })
    return NextResponse.json(r, { status: r.error && !r.items.length && !r.summary ? 502 : 200 })
  }
  return apiError(400, 'unknown_action')
}
