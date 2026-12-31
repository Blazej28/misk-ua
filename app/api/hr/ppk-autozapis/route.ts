import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { birthDateFromPesel } from '@/lib/hr/pesel'
import { reenrolGroup } from '@/lib/hr/ppk-reenrol'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET ?companyId – pracownicy bez wpłat do PPK i ich grupa przy autozapisie 2027 (bez numeru PESEL w odpowiedzi). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const { data, error } = await createServiceRoleClient()
    .from('employees')
    .select('id, first_name, last_name, pesel, birth_date, ppk, status, contract_type')
    .eq('company_id', companyId!)
    .order('last_name')
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  const active = (data ?? []).filter(e => e.status !== 'terminated')
  const rows = active
    .filter(e => !e.ppk)
    .map(e => {
      const birth = (e.birth_date as string | null)?.slice(0, 10) || birthDateFromPesel(e.pesel as string | null)
      return {
        id: e.id,
        name: `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim(),
        contract_type: e.contract_type,
        group: reenrolGroup(birth),
      }
    })
  return NextResponse.json({ rows, saving: active.length - rows.length }, { headers: { 'Cache-Control': 'no-store' } })
}
