import { NextRequest, NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/session'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { ensureOwnWriter, ownProtocolCompanies } from '@/lib/invoicing/site-protocols-server'
import { WO_T } from '@/lib/invoicing/writer-offer-texts'

export const dynamic = 'force-dynamic'

/**
 * POST /api/invoicing/site-protocols/own-writer { company_id } — „Wystaw protokół” we własnej firmie:
 * Właściciel, Administrator, Fakturzysta albo osoba z uprawnieniem „Protokoły” sporządza protokół sam,
 * bez zapraszania protokolanta z zewnątrz. Zakłada (raz) wiersz protokolanta z własnej firmy i zwraca adres formularza.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  if (!companyId) return NextResponse.json({ error: 'Brak firmy' }, { status: 400 })
  if (!(await ownProtocolCompanies(user.id)).has(companyId))
    return NextResponse.json({ error: WO_T.ownForbidden }, { status: 403 })
  const disabled = await moduleDisabledMessage(companyId, 'site_protocols')
  if (disabled) return NextResponse.json({ error: disabled }, { status: 403 })
  const r = await ensureOwnWriter(companyId, user)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 500 })
  return NextResponse.json({ url: `/protokolant/nowy?firma=${encodeURIComponent(companyId)}` })
}
