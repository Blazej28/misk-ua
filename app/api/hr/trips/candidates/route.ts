import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { canView } from '@/lib/team'
import { tripCandidates } from '@/lib/hr/trips/store'

export const dynamic = 'force-dynamic'

const DT = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/

/**
 * GET ?companyId&start&end&person=e:<id>|w:<id>&tripId&q
 * → { candidates } – bilety, hotele i inne dokumenty z Zakupów i Moich dokumentów do przypięcia do delegacji.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const start = sp.get('start') ?? ''
  const end = sp.get('end') || start
  const q = (sp.get('q') ?? '').trim()
  if (!q && (!DT.test(start) || !DT.test(end))) return NextResponse.json({ candidates: [] })
  const person = sp.get('person') ?? ''
  const candidates = await tripCandidates(createServiceRoleClient(), {
    companyId: companyId!,
    start: DT.test(start) ? start : new Date().toISOString().slice(0, 16),
    end: DT.test(end) ? end : new Date().toISOString().slice(0, 16),
    personKey: /^[ew]:[0-9a-f-]{36}$/i.test(person) ? person : null,
    q,
    tripId: sp.get('tripId'),
    seesPurchases: canView(auth.access.role ?? 'company_owner', auth.access.permissions, 'documents'),
    seesDocuments: auth.access.permissions.includes('documents'),
  }).catch(() => [])
  return NextResponse.json({ candidates }, { headers: { 'Cache-Control': 'no-store' } })
}
