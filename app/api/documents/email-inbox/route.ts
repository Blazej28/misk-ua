import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { companyInboxAddress, recentInboxLog } from '@/lib/email/inbound'

export const dynamic = 'force-dynamic'

/** GET /api/documents/email-inbox?companyId=… – adres firmy do przekazywania faktur mailem i ostatnie maile. */
export async function GET(request: NextRequest) {
  const companyId = new URL(request.url).searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  const [address, recent] = await Promise.all([companyInboxAddress(companyId!), recentInboxLog(companyId!)])
  return NextResponse.json(
    { address, recent, active: !!process.env.RESEND_INBOUND_WEBHOOK_SECRET && !!process.env.RESEND_API_KEY },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** POST /api/documents/email-inbox { companyId } – nowy adres (stary przestaje działać). Tylko z uprawnieniem „Faktury”. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string }
  const g = await requireCompanyAccess(body.companyId ?? null, { view: 'documents' })
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && !g.access.permissions.includes('invoices')) {
    return NextResponse.json({ error: 'Adres może zmienić osoba z uprawnieniem „Faktury”.' }, { status: 403 })
  }
  const address = await companyInboxAddress(body.companyId!, { regenerate: true })
  if (!address) return NextResponse.json({ error: 'Nie udało się zmienić adresu.' }, { status: 500 })
  return NextResponse.json({ address })
}
