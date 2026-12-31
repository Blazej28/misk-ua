import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { forbidden, getTeamAccess } from '@/lib/team-server'
import { fetchGrants, groupGrants, normName, storedPermissionsAccess } from '@/lib/ksef/permissions'
import { isDemoCompany } from '@/lib/demo/guard'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'private, no-store' }

const unavailable = (reason: string) =>
  NextResponse.json({ success: true, available: false, reason }, { headers: NO_STORE })

/**
 * GET /api/team/requests/[id]/ksef – „Sprawdź w KSeF” przy prośbie o dostęp.
 * Czy osoba o imieniu i nazwisku z prośby ma uprawnienia w KSeF w kontekście NIP firmy
 * (lista nadanych uprawnień, zapisanym tokenem KSeF firmy z prawem przeglądania uprawnień).
 * Tylko informacja dla właściciela – niczego nie nadaje. Właściciel firmy z rejestru (CEIDG / VAT)
 * nie jest na tej liście: KSeF pokazuje tylko uprawnienia nadane innym osobom.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: req } = await supabase
    .from('company_invitations')
    .select('id, company_id, kind, status, requester_name, users:user_id (name)')
    .eq('id', id)
    .eq('kind', 'request')
    .maybeSingle()
  if (!req) return apiError(404, 'request_not_found')

  const { access, error } = await getTeamAccess(req.company_id as string)
  if (error) return error
  const role = access.membership?.role
  if (!(access.isSuperAdmin || role === 'company_owner' || role === 'company_admin')) {
    return forbidden('Sprawdzenie w KSeF jest dla właściciela albo administratora firmy')
  }

  const name = (
    (req.users as unknown as { name?: string } | null)?.name ||
    (req.requester_name as string | null) ||
    ''
  ).trim()
  const nip = String(access.company.nip ?? '').replace(/\D/g, '')
  if (nip.length !== 10) return unavailable('Firma nie ma poprawnego NIP-u.')
  if (await isDemoCompany(access.company.id)) return unavailable('Firma demo nie łączy się z KSeF.')
  const want = normName(name)
  const wantTokens = want.split(' ').filter(Boolean)
  if (wantTokens.length < 2)
    return unavailable('Ta osoba nie podała imienia i nazwiska – nie ma czego porównać z KSeF.')

  const token = await storedPermissionsAccess(access.company.id, nip, String(access.user.id), 'read')
  if (!token) {
    return unavailable(
      'Firma nie ma zapisanego tokenu KSeF z prawem przeglądania uprawnień. Sprawdzisz to w Integracje → KSeF → „Kto ma jaki dostęp do KSeF” po zalogowaniu do KSeF.',
    )
  }

  let groups
  try {
    groups = groupGrants(await fetchGrants(token)).filter(g => g.kind === 'person')
  } catch (e) {
    return NextResponse.json(
      { success: false, error: `KSeF nie pokazał uprawnień: ${safeErrorText((e as Error).message)}` },
      { status: 502 },
    )
  }
  const matches = groups.flatMap(g => {
    const n = normName(g.name)
    const tokens = n.split(' ')
    const exact = n === want
    // „Jan Kowalski” i „Jan Maria Kowalski” – podobne (wszystkie słowa z prośby są w KSeF)
    const similar = !exact && wantTokens.every(t => tokens.includes(t))
    return exact || similar
      ? [{ name: g.name, id: g.idMasked, exact, permissions: [...new Set(g.permissions.map(p => p.scopePl))] }]
      : []
  })

  return NextResponse.json(
    { success: true, available: true, name, matches, personsInKsef: groups.length },
    { headers: NO_STORE },
  )
}
