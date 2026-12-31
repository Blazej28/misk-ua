import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, notFound, readBody, rowCompany } from '@/lib/przechowalnia/api'
import { composeForSet, sendCustomerMessage } from '@/lib/przechowalnia/notify'
import { CHANNELS, type Channel } from '@/lib/przechowalnia/core'
import { db } from '@/lib/przechowalnia/server'

export const dynamic = 'force-dynamic'

/** POST {kind: receipt|release|replacement, channel?} — wiadomość do klienta z karty kompletu. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const companyId = await rowCompany('tire_sets', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const body = await readBody(request)
  const kind = body.kind === 'release' ? 'release' : body.kind === 'replacement' ? 'replacement' : 'receipt'
  const m = await composeForSet(companyId, id, kind)
  if (!m) return notFound()
  const channel = CHANNELS.includes(body.channel as Channel) ? (body.channel as Channel) : null
  const r = await sendCustomerMessage(companyId, {
    customer: m.customer,
    setId: id,
    kind,
    body: m.body,
    channel,
    actor: g.actor,
    withLink: kind !== 'release',
  })
  if ('error' in r) return errorJson(r.error)
  if (kind === 'replacement')
    await db().from('tire_sets').update({ replacement_notified_at: new Date().toISOString() }).eq('id', id)
  return NextResponse.json(r)
}
