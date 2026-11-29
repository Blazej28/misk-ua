import { createServiceRoleClient } from '@/lib/supabase/server'
import { metaConfigured, metaFromNumber, metaSendMedia, metaSendText } from '@/lib/whatsapp/meta'
import { NextRequest, NextResponse } from 'next/server'
import { requireUser, companyIdsForUser } from '@/lib/auth/company-access'
import { sendOrQueueWhatsApp, sessionOpen } from '@/lib/whatsapp/send'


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
    const { to, message, mediaUrl, template } = await request.json()
    
    if (!to || !message) {
      return NextResponse.json(
        { error: 'Missing required fields: to, message' },
        { status: 400 }
      )
    }
    
    if (!metaConfigured()) {
      return NextResponse.json({ error: 'WhatsApp (Meta) nie jest skonfigurowany' }, { status: 500 })
    }
    const toWa = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`
    // Poza oknem 24 h: szablon „w MiSKA czeka na Ciebie wiadomość”, a treść wyjdzie, gdy osoba odpisze
    if (!mediaUrl && !(await sessionOpen(toWa))) {
      const last = await lastConversation(toWa, __allowed)
      const q = await sendOrQueueWhatsApp({
        to: toWa,
        body: message,
        companyId: last?.company_id ?? null,
        companyName: last?.company_name ?? null,
        userName: last?.user_name ?? null,
        senderLabel: last?.company_name ? `Twojej księgowej (${last.company_name})` : 'Twojej księgowej',
        // „mamy odpowiedź na Twoje pytanie” zamiast „masz wiadomość”, gdy to odpowiedź na pytanie tej osoby
        template: template === 'adminAnswer' ? 'adminAnswer' : 'waiting',
      })
      if (!q.ok && !q.queued) return NextResponse.json({ error: q.error }, { status: 502 })
      return NextResponse.json({
        success: true,
        queued: true,
        messageSid: q.ok ? q.sid : null,
        status: 'queued',
        note: q.ok
          ? 'Osoba nie pisała od ponad 24 h: wysłaliśmy jej powiadomienie, a treść dostanie, gdy odpisze.'
          : `Treść czeka w kolejce, ale powiadomienie nie wyszło (${q.error}). Dojdzie, gdy osoba sama napisze.`,
      })
    }
    const r = mediaUrl
      ? await metaSendMedia(toWa, mediaUrl, { caption: message, image: /\.(jpe?g|png|webp)(\?|$)/i.test(mediaUrl) })
      : await metaSendText(toWa, message)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 })
    await saveOutgoing({ to: toWa, from: metaFromNumber(), body: message, sid: r.id, status: 'sent', mediaUrl, userId: __userId, allowed: __allowed })
    return NextResponse.json({ success: true, messageSid: r.id, status: 'sent' })
    
  } catch (error) {
    console.error('[v0] WhatsApp send error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to send message' },
      { status: 500 }
    )
  }
}

async function lastConversation(to: string, allowed: string[] | null) {
  let q = createServiceRoleClient()
    .from('whatsapp_messages')
    .select('company_id, company_name, user_name')
    .or(`from_number.eq."${to.replace(/"/g, '')}",to_number.eq."${to.replace(/"/g, '')}"`)
    .not('company_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
  if (allowed !== null) q = q.in('company_id', allowed)
  const { data } = await q
  return data?.[0] ?? null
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

// Status wiadomości (aktualizowany przez webhook Meta)
export async function GET(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const messageSid = new URL(request.url).searchParams.get('messageSid')
  if (!messageSid) return NextResponse.json({ error: 'Missing messageSid parameter' }, { status: 400 })
  const ids = await companyIdsForUser(u.user)
  let q = createServiceRoleClient().from('whatsapp_messages').select('message_sid, status').eq('message_sid', messageSid).limit(1)
  if (ids !== null) q = q.in('company_id', ids)
  const { data } = await q
  const m = data?.[0]
  if (!m) return NextResponse.json({ error: 'Nie znaleziono' }, { status: 404 })
  return NextResponse.json({ sid: m.message_sid, status: m.status, errorCode: null, errorMessage: null })
}
