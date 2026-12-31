import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { SICK_CAUSES, type SickCause } from '@/lib/hr/sickness'
import { computeSickLeave } from '@/lib/hr/sickness-server'

export const dynamic = 'force-dynamic'

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** GET ?companyId&employeeId&from&to&cause[&letter][&base][&type&code&rate] – podział L4 na wynagrodzenie chorobowe i zasiłek z kwotami (z okresem wyczekiwania) albo zasiłek macierzyński / opiekuńczy. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const from = sp.get('from') ?? ''
  const to = sp.get('to') ?? ''
  if (!DATE.test(from) || !DATE.test(to) || to < from) return jsonError(400, 'Podaj poprawne daty od–do')
  const cause = (SICK_CAUSES.some(c => c.value === sp.get('cause')) ? sp.get('cause') : 'standard') as SickCause
  const base = Number(String(sp.get('base') ?? '').replace(',', '.'))
  const r = await computeSickLeave(createServiceRoleClient(), {
    companyId: companyId!,
    employeeId: sp.get('employeeId') ?? '',
    from,
    to,
    cause,
    letter: sp.get('letter'),
    base: base > 0 ? base : null,
    type: sp.get('type') ?? 'sick_leave',
    code: sp.get('code'),
    rate: Number(String(sp.get('rate') ?? '').replace(',', '.')) || null,
  })
  if (!r) return apiError(404, 'employee_not_found')
  return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } })
}
