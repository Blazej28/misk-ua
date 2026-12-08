import { NextRequest, NextResponse, after } from 'next/server'
import { appBaseUrl } from '@/lib/email/signature'
import { normalizeCustomerPhone } from '@/lib/client-comm/core'
import { applyProviderStatus, saveInbound } from '@/lib/client-comm/inbound'
import { isValidTwilioSignature, miskTwilioCredentials } from '@/lib/client-comm/providers'
import { unsealToken } from '@/lib/client-comm/secret'
import { db, type ChannelRow } from '@/lib/client-comm/server'

export const dynamic = 'force-dynamic'

const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>'

/**
 * Twilio: odpowiedzi klientów (SMS/WhatsApp) na numer firmy i statusy wysłanych wiadomości.
 * Firma = właściciel numeru „To” (customer_comm_channels). Podpis X-Twilio-Signature sprawdzamy tokenem
 * konta, do którego numer należy (firmy albo MiSK) – bez ważnego podpisu nic nie zapisujemy.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  if (!form) return new NextResponse('Bad Request', { status: 400 })
  const params: Record<string, string> = {}
  for (const [k, v] of form.entries()) if (typeof v === 'string') params[k] = v
  const isWa = (params.To || params.From || '').startsWith('whatsapp:')
  const status = params.MessageStatus || params.SmsStatus
  const isStatus = !!status && !params.Body && status !== 'received'
  // Numer firmy: przy odpowiedzi klienta to „To”, przy statusie wysłanej wiadomości „From”
  const companyNumber = normalizeCustomerPhone((isStatus ? params.From : params.To) || '')
  if (!companyNumber) return new NextResponse(EMPTY_TWIML, { headers: { 'Content-Type': 'text/xml' } })
  const { data } = await db()
    .from('customer_comm_channels')
    .select('id, company_id, channel, mode, provider, status, sender_number, sender_name, provider_ref, waba_id, account_ref, secret_sealed, request_note, requested_at, activated_at, last_error')
    .eq('provider', 'twilio')
    .eq('sender_number', companyNumber)
    .eq('channel', isWa ? 'whatsapp' : 'sms')
    .neq('status', 'off')
    .limit(2)
  const rows = (data ?? []) as ChannelRow[]
  if (rows.length !== 1) return new NextResponse(EMPTY_TWIML, { headers: { 'Content-Type': 'text/xml' } })
  const cfg = rows[0]
  const own = unsealToken(cfg.secret_sealed)
  const authToken = own ? own.split(':')[1] : miskTwilioCredentials()?.authToken
  const url = `${appBaseUrl()}/api/client-comm/twilio`
  if (!authToken || !isValidTwilioSignature(authToken, url, params, request.headers.get('x-twilio-signature'))) {
    console.warn('[client-comm/twilio] odrzucono żądanie bez ważnego podpisu')
    return new NextResponse('Forbidden', { status: 403 })
  }
  after(async () => {
    if (isStatus) await applyProviderStatus(params.MessageSid || params.SmsSid || '', status!, params.ErrorCode ? `Twilio ${params.ErrorCode}` : null)
    else
      await saveInbound({
        cfg,
        channel: isWa ? 'whatsapp' : 'sms',
        from: (params.From || '').replace(/^whatsapp:/, ''),
        providerId: params.MessageSid || params.SmsSid || `tw-${Date.now()}`,
        text: params.Body || '',
        contactName: params.ProfileName || null,
      })
  })
  return new NextResponse(EMPTY_TWIML, { headers: { 'Content-Type': 'text/xml' } })
}
