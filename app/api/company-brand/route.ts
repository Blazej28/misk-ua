import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'
import { normalizeHex } from '@/lib/brand-color'

export const dynamic = 'force-dynamic'

/**
 * GET /api/company-brand?companyId=… → { color, company, mine }
 * `mine` = własny kolor tej osoby (users.brand_color), `company` = kolor firmy, `color` = ten, który widać (własny wygrywa).
 * null = standardowy. Każda osoba w firmie, także Pracownik.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { ownOnly: true })
  if (g.error) return g.error
  const db = createServiceRoleClient()
  const [c, u] = await Promise.all([
    db.from('companies').select('brand_color').eq('id', companyId!).maybeSingle(),
    db.from('users').select('brand_color').eq('id', g.access.user.id).maybeSingle(),
  ])
  const hex = (r: typeof c) => (r.error ? null : normalizeHex((r.data as { brand_color?: string | null })?.brand_color))
  const company = hex(c)
  const mine = hex(u)
  return NextResponse.json(
    { success: true, color: mine ?? company, company, mine },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * PUT /api/company-brand { companyId, color: '#rrggbb' | null, scope?: 'moje' | 'firma' }
 * 'moje' – kolor tylko u tej osoby (każdy), 'firma' (domyślnie) – kolor dla osób bez własnego: Właściciel/Administrator albo superadmin.
 */
export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const mine = body?.scope === 'moje'
  const g = await requireCompanyAccess(companyId, mine ? { ownOnly: true } : { write: true })
  if (g.error) return g.error
  // „Widok jako” nie zmienia wyglądu oglądanej osoby
  if (g.access.previewBy ?? g.access.user.previewBy)
    return jsonError(403, 'W podglądzie „jako użytkownik” nie można zapisywać')
  if (!mine && !(g.access.isSuperAdmin || isTeamAdminRole(g.access.role)))
    return jsonError(403, 'Kolor firmy zmienia jej administrator. Swój kolor ustawisz w „Mój kolor”.')
  const color = body?.color === null ? null : normalizeHex(body?.color)
  if (body?.color !== null && !color) return jsonError(400, 'Podaj kolor w formacie #rrggbb')
  const patch = { brand_color: color, updated_at: new Date().toISOString() }
  const db = createServiceRoleClient()
  const { error } = mine
    ? await db.from('users').update(patch).eq('id', g.access.user.id)
    : await db.from('companies').update(patch).eq('id', companyId!)
  if (error) return jsonError(500, 'Nie udało się zapisać koloru')
  return NextResponse.json({ success: true, color })
}
