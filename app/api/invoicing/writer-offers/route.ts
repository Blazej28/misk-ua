import { apiError } from '@/lib/http/api-errors'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { appBaseUrl } from '@/lib/invoicing/invoice-email'
import { trySendEmail } from '@/lib/team-server'
import {
  OFFER_PATH,
  clientDefaultsOf,
  newOfferToken,
  offerExpired,
  type WriterOffer,
} from '@/lib/invoicing/writer-offers'
import { WO_T } from '@/lib/invoicing/writer-offer-texts'

export const dynamic = 'force-dynamic'

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** GET /api/invoicing/writer-offers?company_id=… — prośby „Zostań protokolantem firmy” wysłane przez tę firmę. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, 'invoices')
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('protocol_writer_offers')
    .select(
      'id, token, writer_name, target_name, target_nip, target_email, status, created_at, expires_at, accepted_at, defaults, companies:company_id(name)',
    )
    .eq('from_company_id', companyId!)
    .neq('status', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) return dbError(error.message)
  const base = appBaseUrl(request.nextUrl.origin)
  return NextResponse.json({
    offers: ((data ?? []) as unknown as (WriterOffer & { companies: { name: string } | null })[]).map(
      ({ token, companies, defaults, ...o }) => ({
        ...o,
        site: (defaults as Record<string, string>)?.site ?? null,
        accepted_company: companies?.name ?? null,
        expired: o.status === 'pending' && offerExpired(o),
        invite_url: o.status === 'pending' && token ? `${base}${OFFER_PATH}${token}` : null,
      }),
    ),
  })
}

/**
 * POST /api/invoicing/writer-offers { company_id, target_name, target_nip?, target_email?, site?, contract_number?, note?, send_email? }
 * — prośba do podwykonawcy: „chcę zostać protokolantem Twojej firmy”. Protokolantem zostaje zalogowana osoba;
 * dane zleceniodawcy = ta firma. Zwraca link do skopiowania / WhatsAppa i wysyła e-mail, gdy podano adres.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const user = await getSessionUser()
  if (!user) return apiError(401, 'login')
  // Limit zaproszeń z domeny aplikacji: 30 na godzinę na osobę (A-L9, przegląd 15.12)
  if (await keyRateLimited('writer-offer', user.id, 30, 60 * 60 * 1000))
    return NextResponse.json({ error: 'Za dużo zaproszeń w ciągu godziny – spróbuj później' }, { status: 429 })
  const targetName = str(body.target_name, 300)
  if (!targetName) return NextResponse.json({ error: WO_T.noTarget }, { status: 400 })
  const targetEmail = str(body.target_email, 200)?.toLowerCase() ?? null
  if (targetEmail && !EMAIL_RE.test(targetEmail)) return NextResponse.json({ error: WO_T.badEmail }, { status: 400 })
  const writerName = str(body.writer_name, 200) ?? str(user.name, 200)
  if (!writerName) return NextResponse.json({ error: WO_T.noWriterName }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { count } = await supabase
    .from('protocol_writer_offers')
    .select('id', { count: 'exact', head: true })
    .eq('from_company_id', companyId!)
    .eq('status', 'pending')
  if ((count ?? 0) >= 20) return NextResponse.json({ error: WO_T.tooMany }, { status: 429 })

  const token = newOfferToken()
  const note = str(body.note, 1000)
  const { data, error } = await supabase
    .from('protocol_writer_offers')
    .insert({
      token,
      from_company_id: companyId,
      from_user_id: user.id,
      writer_name: writerName,
      writer_email: user.email?.toLowerCase() ?? null,
      defaults: await clientDefaultsOf(companyId!, {
        site: str(body.site, 300),
        contract_number: str(body.contract_number, 100),
      }),
      target_name: targetName,
      target_nip: str(body.target_nip, 20),
      target_email: targetEmail,
      note,
    })
    .select('id')
    .single()
  if (error) return dbError(error.message)
  const url = `${appBaseUrl(request.nextUrl.origin)}${OFFER_PATH}${token}`
  const { data: company } = await supabase.from('companies').select('name').eq('id', companyId!).maybeSingle()
  const from = String(company?.name ?? writerName)
  const emailed =
    !!targetEmail && body.send_email !== false
      ? await trySendEmail([targetEmail], WO_T.emailSubject(from), WO_T.emailBody({ from, writer: writerName, note }), {
          label: WO_T.emailButton,
          url,
        })
      : false
  return NextResponse.json({ id: data.id, invite_url: url, emailed, whatsapp_text: WO_T.whatsapp(from, url) })
}
