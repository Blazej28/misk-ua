import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, notFound, readBody, rowCompany } from '@/lib/przechowalnia/api'
import { db, overlaps } from '@/lib/przechowalnia/server'
import { bookingConfirmedText, sendCustomerMessage } from '@/lib/przechowalnia/notify'
import { CHANNELS, localToUtc, type Channel } from '@/lib/przechowalnia/core'
import { T } from '@/lib/przechowalnia/texts'

export const dynamic = 'force-dynamic'

/** PATCH {status?, date?, time?, notify?: true, channel?} — potwierdzenie, przełożenie, wykonanie, odwołanie. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const companyId = await rowCompany('tire_appointments', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const body = await readBody(request)
  const d = db()
  const { data: a } = await d.from('tire_appointments').select('*').eq('id', id).maybeSingle()
  if (!a) return notFound()
  const patch: Record<string, unknown> = {}
  if (['requested', 'confirmed', 'done', 'cancelled'].includes(String(body.status))) patch.status = body.status
  if (body.date && body.time) {
    const s = localToUtc(String(body.date), String(body.time))
    if (!s) return errorJson(T.err.badDate)
    if (await overlaps(companyId, s, a.duration_min, id)) return errorJson(T.err.slotTaken, 409)
    patch.starts_at = s
  }
  const { error } = await d.from('tire_appointments').update(patch).eq('id', id).eq('company_id', companyId)
  if (error) return errorJson(error.message)
  let message: unknown = null
  if (body.notify === true && a.customer_id && (patch.status ?? a.status) === 'confirmed') {
    const { data: c } = await d
      .from('tire_customers')
      .select('*')
      .eq('company_id', companyId)
      .eq('id', a.customer_id)
      .maybeSingle()
    if (c) {
      const channel = CHANNELS.includes(body.channel as Channel) ? (body.channel as Channel) : null
      message = await sendCustomerMessage(companyId, {
        customer: c,
        setId: a.set_id,
        kind: 'booking',
        body: await bookingConfirmedText(companyId, String(patch.starts_at ?? a.starts_at)),
        channel,
        actor: g.actor,
        withLink: false,
      })
    }
  }
  return NextResponse.json({ ok: true, message })
}
