import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { requireMiskInbox } from '@/lib/mail/misk-inbox'
import {
  blockedSenders,
  companyInboxAddress,
  recentInboxLog,
  spamInboxLog,
  setCustomInboxAddress,
} from '@/lib/email/inbound'

/** Adres zmienia tylko Właściciel firmy (i superadmin) – po zmianie stary adres przestaje przyjmować maile. */
const CHANGE_ROLES = ['company_owner']
/** Blokować nadawców może też Administrator. */
const BLOCK_ROLES = ['company_owner', 'company_admin']

export const dynamic = 'force-dynamic'

/** GET /api/documents/email-inbox?companyId=… – adres firmy do przekazywania faktur mailem i ostatnie maile. */
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams
  const companyId = sp.get('companyId')
  const limit = Number(sp.get('limit')) || 5
  // Menu konta (sam adres) – jak dotąd; lista maili – dostęp do maili z adresu MiSK (Poczta → „Kto ma dostęp”)
  if (sp.get('only') !== 'address') {
    const m = await requireMiskInbox(companyId)
    if (m.error) return m.error
  }
  const g = await requireCompanyAccess(
    companyId,
    sp.get('only') === 'address' ? { view: 'documents' } : { ownOnly: true },
  )
  if (g.error) return g.error
  // Menu konta (avatar) potrzebuje tylko adresu – bez listy maili i zablokowanych nadawców
  if (sp.get('only') === 'address') {
    return NextResponse.json(
      { address: await companyInboxAddress(companyId!) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }
  const [address, recent, spam, blocked] = await Promise.all([
    companyInboxAddress(companyId!),
    recentInboxLog(companyId!, limit),
    spamInboxLog(companyId!),
    blockedSenders(companyId!),
  ])
  return NextResponse.json(
    {
      address,
      recent,
      spam,
      blocked,
      active: !!process.env.RESEND_INBOUND_WEBHOOK_SECRET && !!process.env.RESEND_API_KEY,
      canChange: g.access.isSuperAdmin || CHANGE_ROLES.includes(String(g.access.role)),
      canBlock: g.access.isSuperAdmin || BLOCK_ROLES.includes(String(g.access.role)),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST /api/documents/email-inbox { companyId } – nowy adres losowy „nazwa-firmy-xxxxxx”, { companyId, custom: 'kupcy' } – własny adres.
 * Oba tylko Właściciel firmy albo superadmin (stary adres przestaje działać).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; custom?: string }
  const g = await requireCompanyAccess(body.companyId ?? null, { view: 'documents', write: true })
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && !CHANGE_ROLES.includes(String(g.access.role))) {
    return NextResponse.json({ error: 'Adres e-mail firmy może zmienić tylko Właściciel firmy.' }, { status: 403 })
  }
  if (typeof body.custom === 'string') {
    const r = await setCustomInboxAddress(body.companyId!, body.custom)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ address: r.address })
  }
  const address = await companyInboxAddress(body.companyId!, { regenerate: true })
  if (!address) return NextResponse.json({ error: 'Nie udało się zmienić adresu.' }, { status: 500 })
  return NextResponse.json({ address })
}
