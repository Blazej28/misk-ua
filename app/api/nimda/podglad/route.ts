import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRealSessionUser, type SessionUser } from '@/lib/session'
import { strongestMembership, jsonError } from '@/lib/auth/company-access'
import { logCompanyEvent } from '@/lib/company-lifecycle'
import { PREVIEW_COOKIE, PREVIEW_MAX_AGE_S, encodePreview } from '@/lib/auth/preview-as'
import { readPreviewTarget } from '@/lib/auth/preview-as-server'
import { canView, effectivePermissions, isOwnOnlyRole, roleLabel, type ViewArea } from '@/lib/team'
import { safeErrorText } from '@/lib/security/safe-error'
import { SUPPORT_ACCESS_CHOICES, type SupportAccessReason } from '@/lib/support-access'

export const dynamic = 'force-dynamic'

/**
 * „Widok jako użytkownik” superadmina.
 * GET ?companyId=…            → osoby z firmy z rolą, uprawnieniami i obszarami, które widzą + bieżący widok
 * GET ?q=…                    → szukanie osoby w całym programie (imię, nazwisko, e-mail)
 * POST { userId, companyId? } → włącza widok jako ta osoba (ciasteczko HttpOnly, wpis w dzienniku
 *                               dostępu każdej firmy, którą ta osoba widzi)
 * DELETE                      → kończy widok
 * Tylko superadmin (rola sprawdzana w bazie na naprawdę zalogowanym koncie, także w trakcie widoku).
 */

const AREAS: ViewArea[] = [
  'accounting',
  'invoices',
  'documents',
  'finance',
  'fleet',
  'bank',
  'reports',
  'hr',
  'site_workers',
  'team',
]
const ACCOUNTANT_ACCOUNT_ROLES = new Set(['accountant', 'accountant_admin'])
const ACCOUNT_ROLE_LABELS: Record<string, string> = {
  accountant: 'Konto księgowej',
  accountant_admin: 'Konto biura rachunkowego',
  client: 'Konto użytkownika',
}

async function requireRealSuperAdmin(): Promise<{ user: SessionUser; error?: undefined } | { error: NextResponse }> {
  const user = await getRealSessionUser()
  if (!user) return { error: apiError(401, 'login') }
  if (user.role !== 'super_admin') return { error: jsonError(403, 'Tylko superadmin ma dostęp') }
  return { user }
}

type MemberRow = {
  user_id: string
  role: string
  permissions: string[] | null
  created_at: string | null
  users: {
    id: string
    name: string | null
    email: string | null
    role?: string | null
    last_login_at?: string | null
  } | null
}

async function loadMembers(companyId: string) {
  const { data, error } = await createServiceRoleClient()
    .from('company_users')
    .select('user_id, role, permissions, created_at, users:user_id (id, name, email, role, last_login_at)')
    .eq('company_id', companyId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  // Ta sama osoba może mieć dwie role (np. Właściciel i Księgowa): liczy się najmocniejsza, jak w requireCompanyAccess
  const byUser = new Map<string, MemberRow[]>()
  for (const r of (data ?? []) as unknown as MemberRow[]) {
    byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r])
  }
  return [...byUser.values()]
    .filter(rows => rows[0].users?.role !== 'super_admin')
    .map(rows => {
      const m = strongestMembership(rows)!
      const permissions = effectivePermissions(m.role, m.permissions)
      const view = Object.fromEntries(AREAS.map(a => [a, canView(m.role, permissions, a)])) as Record<ViewArea, boolean>
      return {
        userId: m.user_id,
        name: m.users?.name || m.users?.email || 'Bez nazwy',
        email: m.users?.email ?? null,
        lastLoginAt: m.users?.last_login_at ?? null,
        role: m.role,
        roleLabel: roleLabel(m.role),
        otherRoles: rows.filter(r => r !== m).map(r => roleLabel(r.role)),
        permissions,
        ownOnly: isOwnOnlyRole(m.role),
        view,
      }
    })
}

/** Szukanie osoby w całym programie: konto, liczba firm, które widzi, i czy jest gdzieś księgową. */
async function searchUsers(q: string) {
  const supabase = createServiceRoleClient()
  const like = `%${q.replace(/[%_,()]/g, ' ').trim()}%`
  const { data, error } = await supabase
    .from('users')
    .select('id, name, email, role, last_login_at')
    .or(`name.ilike.${like},email.ilike.${like}`)
    .neq('role', 'super_admin')
    .order('name', { ascending: true })
    .limit(20)
  if (error) throw new Error(error.message)
  const users = (data ?? []) as {
    id: string
    name: string | null
    email: string | null
    role: string | null
    last_login_at?: string | null
  }[]
  if (!users.length) return []
  const { data: links } = await supabase
    .from('company_users')
    .select('user_id, company_id, role, companies!inner(deleted_at)')
    .in(
      'user_id',
      users.map(u => u.id),
    )
    .is('companies.deleted_at', null)
  const byUser = new Map<string, { companies: Set<string>; accountantIn: Set<string> }>()
  for (const l of (links ?? []) as { user_id: string; company_id: string; role: string }[]) {
    const e = byUser.get(l.user_id) ?? { companies: new Set<string>(), accountantIn: new Set<string>() }
    if (!isOwnOnlyRole(l.role)) e.companies.add(l.company_id)
    if (ACCOUNTANT_ACCOUNT_ROLES.has(l.role)) e.accountantIn.add(l.company_id)
    byUser.set(l.user_id, e)
  }
  return users.map(u => {
    const e = byUser.get(u.id)
    const accountant = ACCOUNTANT_ACCOUNT_ROLES.has(u.role ?? '') || (e?.accountantIn.size ?? 0) > 0
    return {
      userId: u.id,
      name: u.name || u.email || 'Bez nazwy',
      email: u.email ?? null,
      lastLoginAt: u.last_login_at ?? null,
      accountLabel: accountant
        ? u.role === 'accountant_admin'
          ? ACCOUNT_ROLE_LABELS.accountant_admin
          : 'Księgowa'
        : (ACCOUNT_ROLE_LABELS[u.role ?? ''] ?? 'Konto użytkownika'),
      accountant,
      companies: e?.companies.size ?? 0,
    }
  })
}

export async function GET(request: NextRequest) {
  const g = await requireRealSuperAdmin()
  if (g.error) return g.error
  const companyId = request.nextUrl.searchParams.get('companyId')
  const q = (request.nextUrl.searchParams.get('q') ?? '').trim()
  try {
    const preview = await readPreviewTarget(g.user.id)
    if (q) {
      if (q.length < 2)
        return NextResponse.json({ success: true, users: [], preview }, { headers: { 'Cache-Control': 'no-store' } })
      return NextResponse.json(
        { success: true, users: await searchUsers(q), preview },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    const members = companyId ? await loadMembers(companyId) : []
    return NextResponse.json({ success: true, members, preview }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return jsonError(500, e instanceof Error ? safeErrorText(e.message) : 'Błąd')
  }
}

export async function POST(request: NextRequest) {
  const g = await requireRealSuperAdmin()
  if (g.error) return g.error
  const body = await request.json().catch(() => ({}))
  const userId = typeof body?.userId === 'string' ? body.userId : ''
  const fromCompanyId =
    typeof body?.companyId === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(body.companyId) ? body.companyId : ''
  if (!userId) return jsonError(400, 'Wybierz osobę')
  if (userId === g.user.id) return jsonError(400, 'To Twoje konto')
  // Powód obowiązkowy (regulamin § 10a): bez niego widok się nie włącza, a wpis w dzienniku firmy go pokazuje
  const reason = SUPPORT_ACCESS_CHOICES.includes(body?.reason) ? (body.reason as SupportAccessReason) : null
  if (!reason) return jsonError(400, 'Wybierz powód wejścia – zapisze się w dzienniku dostępu firmy')
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 300) : ''

  const supabase = createServiceRoleClient()
  const { data: target } = await supabase.from('users').select('id, name, email, role').eq('id', userId).maybeSingle()
  if (!target) return jsonError(404, 'Nie ma takiej osoby')
  if (target.role === 'super_admin') return jsonError(400, 'Innego superadmina nie da się tak oglądać')
  const targetName = String(target.name || target.email || 'Bez nazwy')

  // Firmy, które ta osoba widzi: w dzienniku dostępu każdej z nich zostaje wpis
  const { data: links } = await supabase
    .from('company_users')
    .select('company_id, role, companies!inner(id, name, nip, deleted_at)')
    .eq('user_id', userId)
    .is('companies.deleted_at', null)
  const byCompany = new Map<
    string,
    { company: { id: string; name: string | null; nip: string | null }; roles: string[] }
  >()
  for (const l of (links ?? []) as unknown as {
    company_id: string
    role: string
    companies: { id: string; name: string | null; nip: string | null }
  }[]) {
    const e = byCompany.get(l.company_id) ?? { company: l.companies, roles: [] }
    e.roles.push(l.role)
    byCompany.set(l.company_id, e)
  }
  await Promise.all(
    [...byCompany.values()].map(({ company, roles }) =>
      logCompanyEvent({
        company,
        action: 'superadmin_access',
        actor: { id: g.user.id, name: g.user.name },
        details: {
          source: 'preview_as',
          reason,
          ...(note ? { note } : {}),
          editable: true,
          previewed_user_id: target.id,
          previewed_user_name: targetName,
          previewed_role: strongestMembership(roles.map(role => ({ role })))?.role ?? null,
        },
      }),
    ),
  )

  const res = NextResponse.json({
    success: true,
    user: { userId: target.id, name: targetName, accountRole: target.role },
    companies: byCompany.size,
  })
  res.cookies.set(PREVIEW_COOKIE, encodePreview({ companyId: fromCompanyId, userId, by: g.user.id }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: PREVIEW_MAX_AGE_S,
  })
  return res
}

export async function DELETE() {
  // Zakończyć widok może każdy zalogowany (np. gdy rola superadmina została odebrana w trakcie)
  const res = NextResponse.json({ success: true })
  res.cookies.set(PREVIEW_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  return res
}
