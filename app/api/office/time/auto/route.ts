import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { userMemberships } from '@/lib/office/time-server'
import { autoTrackedCompanies, warsawDate } from '@/lib/office/time-core'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
/** Przeglądarka wysyła co minutę; większa porcja to błąd albo nadużycie. */
const MAX_CHUNK_SECONDS = 180

async function tracked(userId: string, role: string, companyId: string) {
  if (!companyId || role === 'super_admin') return false
  return autoTrackedCompanies(await userMemberships(userId)).includes(companyId)
}

/** GET ?company_id= – czy czas przy tej firmie liczy się sam i ile już jest dziś. */
export async function GET(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const companyId = request.nextUrl.searchParams.get('company_id') ?? ''
  if (!(await tracked(u.user.id, u.user.role, companyId))) return NextResponse.json({ track: false }, { headers: NO_STORE })
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('office_time_auto').select('seconds').eq('user_id', u.user.id).eq('company_id', companyId).eq('work_date', warsawDate()).maybeSingle()
  return NextResponse.json({ track: true, seconds: Number(data?.seconds ?? 0) }, { headers: NO_STORE })
}

/** POST { company_id, seconds } – dolicza czas pracy przy kliencie (dzień w czasie polskim). */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = await request.json().catch(() => ({}))
  const companyId = String(body.company_id ?? '')
  const seconds = Math.round(Number(body.seconds))
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_CHUNK_SECONDS) return NextResponse.json({ error: 'Nieprawidłowy czas' }, { status: 400, headers: NO_STORE })
  if (!(await tracked(u.user.id, u.user.role, companyId))) return NextResponse.json({ track: false }, { headers: NO_STORE })
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.rpc('office_time_auto_add', { p_user: u.user.id, p_company: companyId, p_date: warsawDate(), p_seconds: seconds })
  if (error) return NextResponse.json({ error: error.message }, { status: 500, headers: NO_STORE })
  return NextResponse.json({ track: true, seconds: Number(data ?? 0) }, { headers: NO_STORE })
}
