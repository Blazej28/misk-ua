import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { DUTIES } from '@/lib/business-duties/content'
import { cleanProfile, isDate, type DutyMark } from '@/lib/business-duties/core'
import { dutiesSummary, loadDuties, markDuty, saveDutyProfile } from '@/lib/business-duties/server'
import { apiError } from '@/lib/http/api-errors'
import { isIndustry } from '@/lib/onboarding/rules'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }

/**
 * BHP i obowiązki (Firma → „BHP i obowiązki”).
 * GET ?company_id – profil firmy i odhaczenia; z &skrot=1 sam postęp na Panel klienta.
 * PUT { company_id, profile: { industry, staff, traits } } – zapis profilu.
 * PATCH { company_id, item, status: 'have' | 'na' | null, valid_until? } – odhaczenie punktu listy.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  try {
    return NextResponse.json(
      sp.get('skrot') === '1' ? await dutiesSummary(companyId!) : await loadDuties(companyId!),
      NO_STORE,
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

async function guardWrite(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const companyId = typeof body?.company_id === 'string' ? body.company_id : null
  // Listę prowadzi osoba od dokumentów albo Kadry (rola Kadry nie ma uprawnienia do dokumentów)
  const documents = await requireCompanyAccess(companyId, { permission: 'documents', write: true })
  const g = documents.error ? await requireCompanyAccess(companyId, { permission: 'hr', write: true }) : documents
  if (g.error) return { error: g.error }
  if (g.access.previewBy) return { error: jsonError(403, 'W podglądzie jako użytkownik nie można nic zmieniać.') }
  return { body: body!, companyId: companyId!, userId: g.access.user.id }
}

export async function PUT(request: NextRequest) {
  const g = await guardWrite(request)
  if (g.error) return g.error
  const profile = cleanProfile(g.body.profile, isIndustry)
  if (!profile) return apiError(400, 'invalid_data')
  try {
    await saveDutyProfile(g.companyId, profile, g.userId)
    return NextResponse.json({ ok: true, profile })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export async function PATCH(request: NextRequest) {
  const g = await guardWrite(request)
  if (g.error) return g.error
  const duty = DUTIES.find(d => d.id === g.body.item)
  const { status, valid_until: until = null } = g.body
  if (!duty || !(status === null || status === 'have' || status === 'na')) return apiError(400, 'invalid_data')
  if (duty.kind === 'watch' && status === 'have') return apiError(400, 'invalid_data')
  if (until !== null && !isDate(until)) return apiError(400, 'invalid_date')
  const mark: DutyMark | null = status && { status, valid_until: status === 'have' && duty.expires ? until : null }
  try {
    await markDuty(g.companyId, duty.id, mark, g.userId)
    return NextResponse.json({ ok: true, mark })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
