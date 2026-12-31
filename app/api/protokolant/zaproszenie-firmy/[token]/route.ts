import { NextRequest, NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/session'
import {
  acceptOffer,
  acceptableCompanies,
  loadOfferByToken,
  offerExpired,
  suggestedCompany,
} from '@/lib/invoicing/writer-offers'
import { WO_T } from '@/lib/invoicing/writer-offer-texts'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

/**
 * GET /api/protokolant/zaproszenie-firmy/[token] — podgląd prośby zleceniodawcy „Zostań protokolantem firmy” (bez logowania).
 * Zalogowanej osobie zwraca też jej firmy, w których może przyjąć protokolanta (Właściciel / Administrator).
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const o = await loadOfferByToken(token)
  if (!o || o.status !== 'pending')
    return NextResponse.json({ error: WO_T.notFound }, { status: 404, headers: noStore })
  if (offerExpired(o)) return NextResponse.json({ error: WO_T.expired }, { status: 410, headers: noStore })
  const user = await getSessionUser()
  const companies = user ? await acceptableCompanies(user.id, o.from_company_id) : []
  return NextResponse.json(
    {
      from_company: o.from_company_name,
      writer_name: o.writer_name,
      target_name: o.target_name,
      target_email: o.target_email,
      site: (o.defaults as Record<string, string>)?.site ?? null,
      note: o.note,
      logged_in_as: user?.email ?? null,
      companies: companies.map(c => ({ id: c.id, name: c.name })),
      suggested_company_id: suggestedCompany(companies, o.target_nip),
    },
    { headers: noStore },
  )
}

/** POST { company_id } — właściciel/administrator firmy podwykonawcy przyjmuje prośbę: osoba z prośby zostaje protokolantem tej firmy. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: WO_T.loginFirst }, { status: 401 })
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const o = await loadOfferByToken(token)
  if (!o) return NextResponse.json({ error: WO_T.notFound }, { status: 404 })
  const r = await acceptOffer(o, user, typeof body.company_id === 'string' ? body.company_id : null)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, company: r.companyName, client: o.from_company_name, writer: o.writer_name })
}
