import { createServiceRoleClient } from '@/lib/supabase/server'
import { metaFromNumber, metaSendMedia, metaSendText, useMetaProvider } from '@/lib/whatsapp/meta'
import { NextRequest, NextResponse } from 'next/server'
import twilio from 'twilio'
import { requireUser, companyIdsForUser } from '@/lib/auth/company-access'

// Initialize Twilio client
const getTwilioClient = () => {
  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN
  
  if (!accountSid || !authToken) {
    throw new Error('Twilio credentials not configured')
  }
  
  return twilio(accountSid, authToken)
}

// Send WhatsApp message
export async function POST(request: NextRequest) {
  let __userId: string | null = null
  let __allowed: string[] | null = null
  {
    // Wysłać wiadomość można tylko do numeru z rozmowy firmy, do której użytkownik ma dostęp
    const __u = await requireUser()
    if (__u.error) return __u.error
    const __b = await request.clone().json().catch(() => ({}))
    const __to = String(__b?.to ?? '')
    const __wa = __to.startsWith('whatsapp:') ? __to : `whatsapp:${__to}`
    const __ids = await companyIdsForUser(__u.user)
    __userId = __u.user.id
    __allowed = __ids
    if (__ids !== null) {
      const { data: __hit } = __ids.length
        ? await createServiceRoleClient()
            .from('whatsapp_messages')
            .select('id')
            .in('company_id', __ids)
            .or(`from_number.eq."${__wa.replace(/"/g, '')}",to_number.eq."${__wa.replace(/"/g, '')}"`)
            .limit(1)
        : { data: [] }
      if (!__hit || __hit.length === 0) {
        return NextResponse.json({ error: 'Brak dostępu do tego numeru' }, { status: 403 })
      }
    }
  }
  try {
    const { to, message, mediaUrl } = await request.json()
    
    if (!to || !message) {
      return NextResponse.json(
        { error: 'Missing required fields: to, message' },
        { status: 400 }
      )
    }
    
    if (useMetaProvider()) {
      const toWa = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`
      const r = mediaUrl
        ? await metaSendMedia(toWa, mediaUrl, { caption: message, image: /\.(jpe?g|png|webp)(\?|$)/i.test(mediaUrl) })
        : await metaSendText(toWa, message)
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 })
      await saveOutgoing({ to: toWa, from: metaFromNumber(), body: message, sid: r.id, status: 'sent', mediaUrl, userId: __userId, allowed: __allowed })
      return NextResponse.json({ success: true, messageSid: r.id, status: 'sent' })
    }

    const client = getTwilioClient()
    const fromNumber = process.env.TWILIO_WHATSAPP_NUMBER
    
    if (!fromNumber) {
      return NextResponse.json(
        { error: 'TWILIO_WHATSAPP_NUMBER not configured' },
        { status: 500 }
      )
    }
    
    // Format phone number for WhatsApp
    const toWhatsApp = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`
    const fromWhatsApp = fromNumber.startsWith('whatsapp:') ? fromNumber : `whatsapp:${fromNumber}`
    
    // Build message options
    const messageOptions: {
      from: string
      to: string
      body: string
      mediaUrl?: string[]
    } = {
      from: fromWhatsApp,
      to: toWhatsApp,
      body: message,
    }
    
    // Add media if provided (e.g., sending a document back)
    if (mediaUrl) {
      messageOptions.mediaUrl = [mediaUrl]
    }
    
    const result = await client.messages.create(messageOptions)
    
    // Zapis wysłanej wiadomości (historia rozmowy i licznik zużycia firmy)
    await saveOutgoing({ to: toWhatsApp, from: fromWhatsApp, body: message, sid: result.sid, status: result.status, mediaUrl, userId: __userId, allowed: __allowed })
    
    return NextResponse.json({
      success: true,
      messageSid: result.sid,
      status: result.status
    })
    
  } catch (error) {
    console.error('[v0] WhatsApp send error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to send message' },
      { status: 500 }
    )
  }
}

async function saveOutgoing(m: {
  to: string
  from: string
  body: string
  sid: string
  status: string
  mediaUrl?: string
  userId: string | null
  allowed: string[] | null
}) {
  try {
    const supabase = createServiceRoleClient()
    // Firma = firma ostatniej wiadomości z tym numerem (spośród firm, do których wysyłający ma dostęp)
    let q = supabase
      .from('whatsapp_messages')
      .select('company_id, company_name, user_name, user_phone')
      .or(`from_number.eq."${m.to.replace(/"/g, '')}",to_number.eq."${m.to.replace(/"/g, '')}"`)
      .not('company_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
    if (m.allowed !== null) q = q.in('company_id', m.allowed)
    const { data } = await q
    const last = data?.[0]
    await supabase.from('whatsapp_messages').insert({
      message_sid: m.sid,
      from_number: m.from,
      to_number: m.to,
      body: m.body,
      media_url: m.mediaUrl ?? null,
      direction: 'outgoing',
      status: m.status || 'sent',
      user_phone: last?.user_phone ?? m.to.replace('whatsapp:', ''),
      user_name: last?.user_name ?? null,
      company_id: last?.company_id ?? null,
      company_name: last?.company_name ?? null,
      processed: true,
    })
  } catch (e) {
    console.error('[whatsapp/send] nie zapisano wysłanej wiadomości', e)
  }
}

// Get message status
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const messageSid = searchParams.get('messageSid')
  
  if (!messageSid) {
    return NextResponse.json(
      { error: 'Missing messageSid parameter' },
      { status: 400 }
    )
  }
  
  try {
    const client = getTwilioClient()
    const message = await client.messages(messageSid).fetch()
    
    return NextResponse.json({
      sid: message.sid,
      status: message.status,
      errorCode: message.errorCode,
      errorMessage: message.errorMessage
    })
  } catch (error) {
    console.error('[v0] WhatsApp status error:', error)
    return NextResponse.json(
      { error: 'Failed to get message status' },
      { status: 500 }
    )
  }
}
