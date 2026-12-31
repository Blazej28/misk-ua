import { apiError } from '@/lib/http/api-errors'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isTeamAdminRole } from '@/lib/team'
import { defaultCompanyLines, LOGO_MAX, LOGO_RE } from '@/lib/email/signature'
import { ensureDefaultSignatures } from '@/lib/email/signature-server'

export const dynamic = 'force-dynamic'

const MISSING = /relation .* does not exist|Could not find the table|schema cache/i

/**
 * GET /api/email-signatures?companyId=… — stopki maili osób w firmie (Ustawienia → „Adres e-mail firmy” → „Stopki maili pracowników”).
 * Właściciel i Administrator widzą i zmieniają stopki wszystkich; pozostali tylko swoją.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { ownOnly: true, write: false })
  if (g.error) return g.error
  const me = g.access.user.id
  const canManageAll = g.access.isSuperAdmin || isTeamAdminRole(g.access.role)
  const supabase = createServiceRoleClient()
  // Każda osoba w firmie dostaje od razu domyślną stopkę-wizytówkę (istniejących nie zmieniamy)
  await ensureDefaultSignatures(companyId!, canManageAll ? undefined : [me])

  const [membersRes, sigRes, companyRes, logoRes] = await Promise.all([
    supabase
      .from('company_users')
      .select('user_id, role, users!company_users_user_id_fkey!inner(id, name, email, phone)')
      .eq('company_id', companyId!),
    supabase
      .from('email_signatures')
      .select('user_id, enabled, full_name, phone, company_lines, show_logo, theme, logo_data, updated_at')
      .eq('company_id', companyId!),
    supabase
      .from('companies')
      .select('name, street, address, postal_code, city, nip, krs')
      .eq('id', companyId!)
      .maybeSingle(),
    supabase.from('invoice_settings').select('logo_data').eq('company_id', companyId!).maybeSingle(),
  ])
  if (sigRes.error && MISSING.test(sigRes.error.message)) {
    return NextResponse.json({ error: 'Stopki maili nie są jeszcze włączone (brak SQL 115).' }, { status: 503 })
  }
  if (membersRes.error) return apiError(500, 'server')
  type U = { id: string; name: string | null; email: string | null; phone: string | null }
  const seen = new Set<string>()
  const people = ((membersRes.data ?? []) as unknown as { user_id: string; role: string; users: U | U[] }[])
    .map(r => ({ role: r.role, u: Array.isArray(r.users) ? r.users[0] : r.users }))
    .filter(r => r.u && !seen.has(r.u.id) && (seen.add(r.u.id), true))
    .filter(r => canManageAll || r.u.id === me)
  // Superadmin spoza firmy: też może mieć stopkę (gdy odpisuje w imieniu firmy)
  if (!people.some(p => p.u.id === me)) {
    people.unshift({
      role: 'super_admin',
      u: { id: me, name: g.access.user.name, email: g.access.user.email, phone: g.access.user.phone ?? null },
    })
  }
  const sigs = new Map((sigRes.data ?? []).map(s => [String(s.user_id), s]))
  const defaults = { company_lines: defaultCompanyLines(companyRes.data ?? {}) }
  const members = people
    .map(({ role, u }) => {
      const s = sigs.get(u.id)
      return {
        user_id: u.id,
        name: u.name ?? '',
        email: u.email ?? '',
        role,
        is_me: u.id === me,
        signature: s
          ? {
              enabled: !!s.enabled,
              full_name: String(s.full_name ?? ''),
              phone: String(s.phone ?? ''),
              company_lines: String(s.company_lines ?? ''),
              show_logo: s.show_logo !== false,
              theme: s.theme === 'light' ? 'light' : 'dark',
              logo: (s.logo_data as string | null) ?? null,
              updated_at: s.updated_at,
            }
          : null,
        suggested: { full_name: u.name ?? '', phone: u.phone ?? '' },
      }
    })
    .sort((a, b) => Number(b.is_me) - Number(a.is_me) || a.name.localeCompare(b.name, 'pl'))
  return NextResponse.json({
    canManageAll,
    members,
    defaults,
    companyLogo: (logoRes.data?.logo_data as string | null) ?? null,
  })
}

/**
 * PUT /api/email-signatures — { companyId, userId, enabled, full_name, phone, company_lines, show_logo, theme, logo? }
 * logo: data URL (własne logo stopki), null (logo firmy), brak pola = bez zmian.
 */
export async function PUT(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.companyId === 'string' ? b.companyId : null
  const g = await requireCompanyAccess(companyId, { ownOnly: true, write: false })
  if (g.error) return g.error
  const userId = typeof b.userId === 'string' && b.userId ? b.userId : g.access.user.id
  const canManageAll = g.access.isSuperAdmin || isTeamAdminRole(g.access.role)
  if (userId !== g.access.user.id && !canManageAll) {
    return NextResponse.json(
      { error: 'Stopki innych osób zmienia tylko Właściciel albo Administrator firmy.' },
      { status: 403 },
    )
  }
  const supabase = createServiceRoleClient()
  if (userId !== g.access.user.id) {
    const { data: m } = await supabase
      .from('company_users')
      .select('user_id')
      .eq('company_id', companyId!)
      .eq('user_id', userId)
      .limit(1)
    if (!m?.length) return NextResponse.json({ error: 'Ta osoba nie należy do firmy.' }, { status: 400 })
  }
  const str = (v: unknown, max: number) => String(v ?? '').slice(0, max)
  const row: Record<string, unknown> = {
    company_id: companyId,
    user_id: userId,
    enabled: b.enabled !== false,
    full_name: str(b.full_name, 120).trim(),
    phone: str(b.phone, 60).trim(),
    company_lines: str(b.company_lines, 1200).trim(),
    show_logo: b.show_logo !== false,
    theme: b.theme === 'light' ? 'light' : 'dark',
    updated_by: g.access.user.id,
    updated_at: new Date().toISOString(),
  }
  if ('logo' in b) {
    const logo = b.logo
    if (logo !== null && (typeof logo !== 'string' || logo.length > LOGO_MAX || !LOGO_RE.test(logo))) {
      return NextResponse.json({ error: 'Logo musi być obrazkiem PNG, JPG lub WebP (do ok. 500 KB).' }, { status: 400 })
    }
    row.logo_data = logo
  }
  const { error } = await supabase.from('email_signatures').upsert(row, { onConflict: 'company_id,user_id' })
  if (error) {
    const msg = MISSING.test(error.message)
      ? 'Stopki maili nie są jeszcze włączone (brak SQL 115).'
      : safeErrorText(error.message)
    return NextResponse.json({ error: safeErrorText(msg) }, { status: safeErrorStatus(msg) })
  }
  return NextResponse.json({ ok: true })
}
