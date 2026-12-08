import { NextRequest, NextResponse } from 'next/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { officeClientsWithoutInvoice } from '@/lib/office-commission/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET ?month=YYYY-MM – klienci biur z prowizją, którym biuro nie wystawiło faktury za miesiąc (domyślnie poprzedni). */
export async function GET(request: NextRequest) {
  const a = await requireSuperAdminUser()
  if (a.error) return a.error
  try {
    const month = request.nextUrl.searchParams.get('month') ?? undefined
    return NextResponse.json(await officeClientsWithoutInvoice(month), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
