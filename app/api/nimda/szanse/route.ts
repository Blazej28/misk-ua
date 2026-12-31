import { NextResponse } from 'next/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { BUSINESS_TIPS } from '@/lib/nightshift/tips'

export const dynamic = 'force-dynamic'

/** GET – panel superadmina „Szanse i pomysły na posty”: wpisy z nocnego przeglądu. */
export async function GET() {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  return NextResponse.json({ tips: BUSINESS_TIPS }, { headers: { 'Cache-Control': 'no-store' } })
}
