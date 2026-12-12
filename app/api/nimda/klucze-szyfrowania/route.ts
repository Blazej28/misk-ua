import { NextResponse } from 'next/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { dataKeyConfigured, reencryptAll } from '@/lib/security/reencrypt'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET – ile zaszyfrowanych wartości jest bieżącym kluczem, a ile starym (tylko liczby). Tylko superadmin. */
export async function GET() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  try {
    return NextResponse.json({ configured: dataKeyConfigured(), columns: await reencryptAll(false) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return jsonError(500, 'Nie udało się sprawdzić kluczy szyfrowania')
  }
}

/** POST – przeszyfrowanie starych wartości bieżącym kluczem (MISK_DATA_KEY). Tylko superadmin. */
export async function POST() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  if (!dataKeyConfigured()) return jsonError(400, 'Najpierw ustaw zmienną MISK_DATA_KEY w Vercelu i wdroż aplikację ponownie.')
  try {
    return NextResponse.json({ configured: true, columns: await reencryptAll(true) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return jsonError(500, 'Nie udało się przeszyfrować danych')
  }
}
