import { NextRequest, NextResponse } from 'next/server'
import { CHANNELS, normalizeCustomerPhone, type CommChannel } from '@/lib/client-comm/core'
import { connectOwnMeta, saveChannel, senderFree } from '@/lib/client-comm/channels'
import { commGuard } from '@/lib/client-comm/guard'
import { sealToken } from '@/lib/client-comm/secret'
import { CC_T } from '@/lib/client-comm/texts'

export const dynamic = 'force-dynamic'

const s = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/**
 * PUT – nadawca jednego kanału firmy (WhatsApp albo SMS). Tylko Właściciel/Administrator.
 * action: manual | request_misk | own_meta | own_smsapi | own_twilio | off
 */
export async function PUT(request: NextRequest) {
  const b = await request.json().catch(() => ({}))
  const g = await commGuard(b.company_id, 'manage')
  if (g.error) return g.error
  const channel = b.channel as CommChannel
  if (!CHANNELS.includes(channel) || channel === 'email') return NextResponse.json({ error: CC_T.err.badChannel }, { status: 400 })
  const action = String(b.action ?? '')
  const now = new Date().toISOString()
  const fail = (error: string, status = 400) => NextResponse.json({ error }, { status })

  if (action === 'manual') {
    const r = await saveChannel(g.companyId, channel, { mode: 'manual', provider: 'manual', status: 'active', provider_ref: null, sender_number: null, secret_sealed: null, waba_id: null, account_ref: null, last_error: null })
    return 'error' in r ? fail(r.error) : NextResponse.json({ ok: true })
  }
  if (action === 'off') {
    const r = await saveChannel(g.companyId, channel, { status: 'off' })
    return 'error' in r ? fail(r.error) : NextResponse.json({ ok: true })
  }
  if (action === 'request_misk') {
    // Numer od MiSK przydziela superadmin (/nimda/komunikacja-klientow) – do tego czasu wysyłka ręczna
    const r = await saveChannel(g.companyId, channel, {
      mode: 'misk',
      provider: channel === 'sms' ? 'smsapi' : 'meta',
      status: 'pending',
      provider_ref: null,
      sender_number: null,
      secret_sealed: null,
      request_note: s(b.note, 500) || null,
      requested_by: g.user.id,
      requested_at: now,
    })
    return 'error' in r ? fail(r.error) : NextResponse.json({ ok: true })
  }
  if (action === 'own_meta') {
    if (channel !== 'whatsapp') return fail(CC_T.err.badChannel)
    const r = await connectOwnMeta(g.companyId, { phoneNumberId: s(b.phone_number_id, 40), wabaId: s(b.waba_id, 40), token: s(b.token, 2000), pin: s(b.pin, 12), userId: g.user.id })
    return 'error' in r ? fail(r.error) : NextResponse.json({ ok: true, number: r.number })
  }
  if (action === 'own_smsapi') {
    if (channel !== 'sms') return fail(CC_T.err.badChannel)
    const token = s(b.token, 500)
    const sender = s(b.sender_name, 11)
    if (token.length < 10) return fail(CC_T.err.smsapiFields)
    const r = await saveChannel(g.companyId, 'sms', { mode: 'own', provider: 'smsapi', status: 'active', sender_name: sender || null, sender_number: null, provider_ref: null, secret_sealed: sealToken(token), activated_at: now, last_error: null, requested_by: g.user.id })
    return 'error' in r ? fail(r.error) : NextResponse.json({ ok: true })
  }
  if (action === 'own_twilio') {
    const sid = s(b.account_sid, 64)
    const token = s(b.auth_token, 128)
    const from = normalizeCustomerPhone(s(b.from, 40))
    if (!/^AC[0-9a-f]{32}$/i.test(sid) || token.length < 16 || !from) return fail(CC_T.err.twilioFields)
    const taken = await senderFree(g.companyId, { number: from })
    if (taken) return fail(taken)
    const r = await saveChannel(g.companyId, channel, { mode: 'own', provider: 'twilio', status: 'active', sender_number: from, provider_ref: from, account_ref: s(b.messaging_service_sid, 64) || null, secret_sealed: sealToken(`${sid}:${token}`), activated_at: now, last_error: null, requested_by: g.user.id })
    return 'error' in r ? fail(r.error) : NextResponse.json({ ok: true })
  }
  return fail(CC_T.err.badAction)
}
