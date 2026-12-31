import { NextResponse } from 'next/server'
import { hrOnlyCompanies, requireUser } from '@/lib/auth/company-access'

export const dynamic = 'force-dynamic'

/**
 * GET /api/office/hr-clients – firmy, w których zalogowana osoba ma tylko rolę „Kadry” (kadry prowadzi ona,
 * księgowość ktoś inny). Panel księgowej pokazuje je w karcie „Firmy, w których prowadzisz kadry”.
 */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  return NextResponse.json({ companies: await hrOnlyCompanies(u.user.id) })
}
