import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyBookings, readBody } from '@/lib/bookings/api'
import { getCatalog, getSettings, saveSettings } from '@/lib/bookings/server'
import { getCompanyModules } from '@/lib/modules/server'
import { db } from '@/lib/bookings/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET ?company_id — ustawienia, usługi, zasoby (także nieaktywne), pracownicy z Kadr do podpięcia. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompanyBookings(companyId)
  if (g.error) return g.error
  try {
    const [settings, catalog, modules, employees] = await Promise.all([
      getSettings(companyId!),
      getCatalog(companyId!, true),
      getCompanyModules(companyId!),
      db().from('employees').select('id, first_name, last_name').eq('company_id', companyId!).limit(500),
    ])
    return NextResponse.json({
      settings,
      ...catalog,
      tire_storage: modules.tire_storage,
      employees: (employees.data ?? []).map(e => ({
        id: String(e.id),
        name: `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim(),
      })),
    })
  } catch (e) {
    return errorJson((e as Error).message, 500)
  }
}

/** PUT {company_id, ...ustawienia} */
export async function PUT(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyBookings(companyId, true)
  if (g.error) return g.error
  const r = await saveSettings(companyId!, body)
  return 'error' in r ? errorJson(r.error) : NextResponse.json({ settings: r })
}
