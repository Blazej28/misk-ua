import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { cleanLeaseInput } from '@/lib/leases/input'
import { keepOwnRefs } from '@/lib/leases/refs'
import { linkLeaseInvoices, loadLeases } from '@/lib/leases/server'
import { todayInPoland } from '@/lib/insurance/reminders'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const MISSING = 'Moduł Leasingi czeka na uruchomienie skryptu SQL 096-leasingi.sql w bazie.'
const missing = (m: string) => /relation .*leases.* does not exist|lease_id|42P01|schema cache/i.test(m)

/** GET /api/leases?company_id&year — wszystkie umowy leasingu firmy (z fakturami, postępem i wskazówkami podatkowymi). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'fleet', module: 'leases' })
  if (g.error) return g.error
  try {
    const leases = await loadLeases({ companyId: companyId! }, sp.get('year') ?? todayInPoland().slice(0, 4))
    return NextResponse.json({ leases, ready: true })
  } catch (e) {
    const msg = (e as Error).message
    if (missing(msg)) return NextResponse.json({ leases: [], ready: false, message: MISSING })
    return NextResponse.json({ error: safeErrorText(msg) }, { status: safeErrorStatus(msg) })
  }
}

/** POST /api/leases — nowa umowa (company_id w treści); od razu przypina pasujące faktury leasingowe z KSeF. */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'fleet', module: 'leases', write: true })
  if (g.error) return g.error
  const { fields, error: invalid } = cleanLeaseInput(b, false)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const supabase = createServiceRoleClient()
  await keepOwnRefs(supabase, companyId!, fields)
  const { data, error } = await supabase
    .from('leases')
    .insert({ ...fields, company_id: companyId, created_by: g.access.user.id })
    .select('*')
    .single()
  if (error)
    return NextResponse.json(
      { error: missing(error.message) ? MISSING : safeErrorText(error.message) },
      { status: missing(error.message) ? 503 : 500 },
    )
  const linked = await linkLeaseInvoices(companyId!).catch(() => ({ checked: 0, linked: 0 }))
  return NextResponse.json({ lease: data, linked: linked.linked })
}
