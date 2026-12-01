import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { blockedSenders, companyInboxAddress, recentInboxLog, setCustomInboxAddress } from '@/lib/email/inbound'

const OWNER_ROLES = ['company_owner', 'company_admin']

export const dynamic = 'force-dynamic'

/** GET /api/documents/email-inbox?companyId=… – adres firmy do przekazywania faktur mailem i ostatnie maile. */
export async function GET(request: NextRequest) {
  const companyId = new URL(request.url).searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  const [address, recent, blocked] = await Promise.all([companyInboxAddress(companyId!), recentInboxLog(companyId!), blockedSenders(companyId!)])
  return NextResponse.json(
    {
      address,
      recent,
      blocked,
      active: !!process.env.RESEND_INBOUND_WEBHOOK_SECRET && !!process.env.RESEND_API_KEY,
      canCustomize: g.access.isSuperAdmin || OWNER_ROLES.includes(String(g.access.role)),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST /api/documents/email-inbox { companyId } – nowy adres domyślny „nazwa-firmy-xxxxxx” (stary przestaje działać),
 * z uprawnieniem „Faktury”. { companyId, custom: 'fachowcy' } – własny adres, tylko Właściciel albo Administrator.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; custom?: string }
  const g = await requireCompanyAccess(body.companyId ?? null, { view: 'documents' })
  if (g.error) return g.error
  if (typeof body.custom === 'string') {
    if (!g.access.isSuperAdmin && !OWNER_ROLES.includes(String(g.access.role))) {
      return NextResponse.json({ error: 'Własny adres może ustawić Właściciel albo Administrator firmy.' }, { status: 403 })
    }
    const r = await setCustomInboxAddress(body.companyId!, body.custom)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ address: r.address })
  }
  if (!g.access.isSuperAdmin && !g.access.permissions.includes('invoices')) {
    return NextResponse.json({ error: 'Adres może zmienić osoba z uprawnieniem „Faktury”.' }, { status: 403 })
  }
  const address = await companyInboxAddress(body.companyId!, { regenerate: true })
  if (!address) return NextResponse.json({ error: 'Nie udało się zmienić adresu.' }, { status: 500 })
  return NextResponse.json({ address })
}
