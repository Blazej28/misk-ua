import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { userMemberships } from '@/lib/office/time-server'
import { resolveOfficeCompany } from '@/lib/office/office-company-core'
import { autoTrackedCompanies, warsawDate } from '@/lib/office/time-core'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
/** Przeglądarka wysyła co minutę; większa porcja to błąd albo nadużycie. */
const MAX_CHUNK_SECONDS = 180

/** Czy czas przy firmie liczy się sam: osoba jest w niej księgową, a firma nie jest jej biurem (?office= / body.office). */
async function tracked(userId: string, role: string, companyId: string, office: string | null) {
  if (!companyId || role === 'super_admin') return false
  const memberships = await userMemberships(userId)
  return autoTrackedCompanies(memberships, resolveOfficeCompany(memberships, office)).includes(companyId)
}

/** GET ?company_id=&office= – czy czas przy tej firmie liczy się sam i ile już jest dziś i w tym miesiącu (tej osoby). */
export async function GET(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id') ?? ''
  if (!(await tracked(u.user.id, u.user.role, companyId, sp.get('office')))) return NextResponse.json({ track: false }, { headers: NO_STORE })
  const supabase = createServiceRoleClient()
  const today = warsawDate()
  const { data } = await supabase
    .from('office_time_auto')
    .select('work_date, seconds')
    .eq('user_id', u.user.id)
    .eq('company_id', companyId)
    .gte('work_date', `${today.slice(0, 7)}-01`)
    .lte('work_date', today)
  const rows = data ?? []
  const seconds = Number(rows.find(r => r.work_date === today)?.seconds ?? 0)
  const month = rows.reduce((a, r) => a + (Number(r.seconds) || 0), 0)
  return NextResponse.json({ track: true, seconds, month_seconds: month }, { headers: NO_STORE })
}

/** POST { company_id, seconds, office? } – dolicza czas pracy przy kliencie (dzień w czasie polskim). */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const companyId = String(body.company_id ?? '')
  const seconds = Math.round(Number(body.seconds))
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_CHUNK_SECONDS) return NextResponse.json({ error: 'Nieprawidłowy czas' }, { status: 400, headers: NO_STORE })
  if (!(await tracked(u.user.id, u.user.role, companyId, typeof body.office === 'string' ? body.office : null))) return NextResponse.json({ track: false }, { headers: NO_STORE })
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.rpc('office_time_auto_add', { p_user: u.user.id, p_company: companyId, p_date: warsawDate(), p_seconds: seconds })
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500, headers: NO_STORE })
  return NextResponse.json({ track: true, seconds: Number(data ?? 0) }, { headers: NO_STORE })
}
