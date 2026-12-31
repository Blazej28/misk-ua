import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { guardCompanyAdmin } from '@/lib/invoicing/api-guard'
import { roleLabel } from '@/lib/team'
import { parsePathBody } from '@/lib/approvals/parse'
import { invalidPathRefs, loadPaths } from '@/lib/approvals/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/approvals/paths?company_id=… – ścieżki akceptacji firmy + osoby do wyboru jako akceptujący. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'accounting' })
  if (g.error) return g.error
  const sb = createServiceRoleClient()
  const [paths, { data: members, error: membersError }, { data: cats }] = await Promise.all([
    loadPaths(companyId!),
    sb
      .from('company_users')
      .select('user_id, role, users!company_users_user_id_fkey!inner(id, name, email)')
      .eq('company_id', companyId!),
    sb
      .from('invoice_categories')
      .select('id, name, archived_at')
      .eq('company_id', companyId!)
      .is('archived_at', null)
      .order('name'),
  ])
  if (membersError) return apiError(500, 'server')
  const people = new Map<string, { id: string; name: string; role: string }>()
  for (const m of (members ?? []) as unknown as {
    user_id: string
    role: string
    users: { name: string | null; email: string | null }
  }[]) {
    if (m.role === 'viewer' || m.role === 'hr') continue
    if (!people.has(m.user_id))
      people.set(m.user_id, {
        id: m.user_id,
        name: m.users?.name || m.users?.email || 'Użytkownik',
        role: roleLabel(m.role),
      })
  }
  return NextResponse.json({
    paths,
    people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl')),
    categories: (cats ?? []).map(c => ({ id: c.id, name: c.name })),
    can_edit: g.access.isSuperAdmin || ['company_owner', 'company_admin'].includes(g.access.role ?? ''),
  })
}

/** POST /api/approvals/paths – nowa ścieżka (Właściciel / Administrator). */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardCompanyAdmin(companyId)
  if (g.error) return g.error
  const p = parsePathBody(b)
  if ('error' in p) return NextResponse.json({ error: p.error }, { status: 400 })
  if (!p.kind) return NextResponse.json({ error: 'Wybierz rodzaj ścieżki' }, { status: 400 })
  if (!p.name) return NextResponse.json({ error: 'Wpisz nazwę ścieżki' }, { status: 400 })
  if (!p.steps.length)
    return NextResponse.json({ error: 'Dodaj co najmniej jeden etap z osobą akceptującą' }, { status: 400 })
  if (p.kind === 'sale') p.category_id = null
  const bad = await invalidPathRefs(companyId!, p)
  if (bad) return NextResponse.json({ error: bad }, { status: 400 })
  const { data, error } = await createServiceRoleClient()
    .from('approval_paths')
    .insert({ company_id: companyId, ...p, created_by: g.user.id })
    .select('id')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ id: data.id })
}
