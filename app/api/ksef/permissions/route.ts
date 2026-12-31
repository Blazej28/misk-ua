import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import {
  compare,
  fetchGrants,
  groupGrants,
  loadSnapshot,
  miskMembers,
  revokeGrants,
  saveSnapshot,
  storedPermissionsAccess,
  type KsefGrantGroup,
  type SnapshotSource,
} from '@/lib/ksef/permissions'
import { isDemoCompany } from '@/lib/demo/guard'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * „Uprawnienia w KSeF” (Integracje → KSeF → Konfiguracja KSeF): kto ma jakie uprawnienia w KSeF w kontekście NIP firmy
 * i jaki ma dostęp w MiSK. Tylko właściciel / administrator.
 * GET  ?companyId=…&saved=1                           → ostatnia lista zapisana w bazie (bez łączenia z KSeF), dopasowanie do MiSK na bieżąco
 * GET  ?companyId=…                                   → lista (zapisanym tokenem z prawem przeglądania uprawnień) albo needsLogin
 * Każda lista pobrana z KSeF (GET, compare, revoke) zapisuje się na stałe w ksef_permission_snapshots.
 * POST { companyId, action: 'compare', grants }       → zestawienie listy pobranej po zalogowaniu właściciela (Profil Zaufany)
 * POST { companyId, action: 'revoke', ids }           → odebranie uprawnień zapisanym tokenem z prawem zarządzania albo needsLogin
 */
async function guard(companyId: string | null, write = false) {
  const g = await requireCompanyAccess(companyId, { write })
  if (g.error) return { error: g.error }
  const a = g.access
  if (!(a.isSuperAdmin || a.role === 'company_owner' || a.role === 'company_admin')) {
    return { error: jsonError(403, 'Uprawnienia w KSeF widzi właściciel albo administrator firmy') }
  }
  if (await isDemoCompany(companyId!)) return { error: jsonError(403, 'Firma demo nie łączy się z KSeF') }
  const { data: company } = await createServiceRoleClient()
    .from('companies')
    .select('id, nip')
    .eq('id', companyId!)
    .maybeSingle()
  const nip = String(company?.nip ?? '').replace(/\D/g, '')
  if (nip.length !== 10) return { error: jsonError(400, 'Firma nie ma poprawnego NIP-u') }
  return { access: a, nip }
}

/** Zapisuje listę z KSeF i zwraca zestawienie z MiSK z datą pobrania */
async function saveAndCompare(companyId: string, groups: KsefGrantGroup[], userId: string, source: SnapshotSource) {
  const fetchedAt = await saveSnapshot(companyId, groups, userId, source)
  return { ...compare(groups, await miskMembers(companyId)), fetchedAt, source }
}

async function list(companyId: string, accessToken: string, userId: string) {
  return saveAndCompare(companyId, groupGrants(await fetchGrants(accessToken)), userId, 'token')
}

export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await guard(companyId)
  if ('error' in g) return g.error
  if (request.nextUrl.searchParams.get('saved') === '1') {
    const snap = await loadSnapshot(companyId!)
    if (!snap) return NextResponse.json({ success: true, saved: false }, { headers: NO_STORE })
    return NextResponse.json(
      {
        success: true,
        saved: true,
        needsLogin: false,
        ...compare(snap.groups, await miskMembers(companyId!)),
        fetchedAt: snap.fetchedAt,
        source: snap.source,
      },
      { headers: NO_STORE },
    )
  }
  const token = await storedPermissionsAccess(companyId!, g.nip, String(g.access.user.id), 'read')
  if (!token) {
    const members = (await miskMembers(companyId!)).map(m => ({ ...m, inKsef: false }))
    return NextResponse.json({ success: true, needsLogin: true, groups: [], members }, { headers: NO_STORE })
  }
  try {
    return NextResponse.json(
      { success: true, needsLogin: false, ...(await list(companyId!, token, String(g.access.user.id))) },
      { headers: NO_STORE },
    )
  } catch (e) {
    return jsonError(502, `KSeF nie pokazał uprawnień: ${safeErrorText((e as Error).message)}`)
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const g = await guard(companyId, true)
  if ('error' in g) return g.error

  if (body.action === 'compare') {
    const raw = Array.isArray(body.grants) ? body.grants.slice(0, 2000) : []
    // lista pobrana po zalogowaniu właściciela (też po odebraniu uprawnień w oknie logowania)
    return NextResponse.json(
      {
        success: true,
        needsLogin: false,
        ...(await saveAndCompare(companyId!, groupGrants(raw), String(g.access.user.id), 'login')),
      },
      { headers: NO_STORE },
    )
  }

  if (body.action === 'revoke') {
    const ids: string[] = (Array.isArray(body.ids) ? body.ids : [])
      .map(String)
      .filter((x: string) => /^[A-Za-z0-9-]{1,100}$/.test(x))
    if (!ids.length) return jsonError(400, 'Nie wskazano uprawnień')
    const token = await storedPermissionsAccess(companyId!, g.nip, String(g.access.user.id), 'manage')
    if (!token) return NextResponse.json({ success: true, needsLogin: true }, { headers: NO_STORE })
    const revoked = await revokeGrants(token, ids)
    return NextResponse.json(
      { success: true, needsLogin: false, revoked, ...(await list(companyId!, token, String(g.access.user.id))) },
      { headers: NO_STORE },
    )
  }
  return apiError(400, 'unknown_operation')
}
