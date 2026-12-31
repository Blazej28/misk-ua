import { apiError } from '@/lib/http/api-errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { metaConfigured, metaFromNumber } from '@/lib/whatsapp/meta'
import { NextRequest, NextResponse } from 'next/server'
import { requireUser, accountantCompanyIds, companyIdsForUser } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { deliverWhatsApp, sendOrQueueWhatsApp, sessionOpen } from '@/lib/whatsapp/send'

// Send WhatsApp message
export async function POST(request: NextRequest) {
  let __userId: string | null = null
  let __allowed: string[] | null = null
  {
    // Wysłać wiadomość można tylko do numeru z rozmowy firmy, do której użytkownik ma dostęp
    const __u = await requireUser()
    if (__u.error) return __u.error
    const __b = await request
      .clone()
      .json()
      .catch(() => ({}))
    const __to = String(__b?.to ?? '')
    const __wa = __to.startsWith('whatsapp:') ? __to : `whatsapp:${__to}`
    // Z numeru MiSKi (podpis „od Twojej księgowej”) pisze tylko księgowa firmy, do numerów z rozmów jej klientów;
    // Kadry, Fakturzysta czy Administrator nie (F-3/G-3, przegląd 15.12). Superadmin bez ograniczeń.
    const __ids = __u.user.role === 'super_admin' ? null : await accountantCompanyIds(__u.user.id)
    // Załącznik tylko z plików aplikacji (prywatny Blob / ten serwer), nie z dowolnego adresu
    const __media = typeof __b?.mediaUrl === 'string' ? __b.mediaUrl : ''
    if (__media) {
      let ok = false
      try {
        const m = new URL(__media)
        ok =
          m.protocol === 'https:' &&
          (m.host === request.nextUrl.host || /\.blob\.vercel-storage\.com$/i.test(m.hostname))
      } catch {
        ok = false
      }
      if (!ok) return NextResponse.json({ error: 'Nieprawidłowy adres załącznika' }, { status: 400 })
    }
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
      return NextResponse.json({ error: 'Missing required fields: to, message' }, { status: 400 })
    }

    if (!metaConfigured()) {
      return NextResponse.json({ error: 'WhatsApp (Meta) nie jest skonfigurowany' }, { status: 500 })
    }
    const toWa = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`
    // Poza oknem 24 h: szablon „w MiSKa czeka na Ciebie wiadomość”, a treść wyjdzie, gdy osoba odpisze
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
    const r = await deliverWhatsApp(
      toWa,
      mediaUrl ? { mediaUrl, caption: message, image: /\.(jpe?g|png|webp)(\?|$)/i.test(mediaUrl) } : { text: message },
    )
    if (!r.ok) {
      console.error('[whatsapp/send] Meta:', r.error)
      return NextResponse.json(
        { error: 'WhatsApp nie przyjął wiadomości. Spróbuj ponownie za chwilę.' },
        { status: 502 },
      )
    }
    await saveOutgoing({
      to: toWa,
      from: metaFromNumber(),
      body: message,
      sid: r.id,
      status: 'sent',
      mediaUrl,
      userId: __userId,
      allowed: __allowed,
    })
    return NextResponse.json({ success: true, messageSid: r.id, status: 'sent' })
  } catch (error) {
    console.error('WhatsApp send error:', error)
    return NextResponse.json(
      { error: safeErrorText(error instanceof Error ? error.message : 'Failed to send message') },
      { status: safeErrorStatus(error instanceof Error ? error.message : 'Failed to send message') },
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
  let q = createServiceRoleClient()
    .from('whatsapp_messages')
    .select('message_sid, status')
    .eq('message_sid', messageSid)
    .limit(1)
  if (ids !== null) q = q.in('company_id', ids)
  const { data } = await q
  const m = data?.[0]
  if (!m) return apiError(404, 'not_found')
  return NextResponse.json({ sid: m.message_sid, status: m.status, errorCode: null, errorMessage: null })
}
