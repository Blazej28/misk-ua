import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { emailAssetBaseUrl, notificationEmailHtml } from '@/lib/email/brand-layout'
import {
  cleanPage,
  cleanSessionId,
  clientIp,
  hashIp,
  isOfficeHours,
  validateLead,
  VISITOR_LIMITS,
} from '@/lib/visitor-chat/core'
import { visitorNotifyRecipients } from '@/lib/visitor-chat/notify'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

function err(status: number, error: string) {
  return NextResponse.json({ success: false, error }, { status, headers: NO_STORE })
}

/**
 * POST /api/visitor-chat/lead { sessionId, page, name, email, phone, message, consent: true }
 * Kontakt zostawiony w czacie dla odwiedzających: zapis do bazy (panel superadmina)
 * i powiadomienie e-mailem (VISITOR_LEADS_NOTIFY_EMAIL albo adresy superadminów).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const v = validateLead(body)
  if ('error' in v) return err(400, v.error)
  const sessionId = cleanSessionId(body?.sessionId)
  const page = cleanPage(body?.page)
  const ipHash = hashIp(clientIp(request.headers))
  const supabase = createServiceRoleClient()

  const hourAgo = new Date(Date.now() - 3_600_000).toISOString()
  const recent = await supabase
    .from('visitor_leads')
    .select('id', { count: 'exact', head: true })
    .eq('ip_hash', ipHash)
    .gte('created_at', hourAgo)
  if (recent.error) return err(503, 'Formularz nie jest jeszcze włączony')
  if ((recent.count ?? 0) >= VISITOR_LIMITS.leadsPerIpPerHour)
    return err(429, 'Kontakt został już zapisany. Odezwiemy się wkrótce.')

  const afterHours = !isOfficeHours()
  const { data: lead, error } = await supabase
    .from('visitor_leads')
    .insert({ session_id: sessionId, ip_hash: ipHash, page, after_hours: afterHours, ...v.lead })
    .select('id, created_at')
    .single()
  if (error || !lead) {
    console.error('[visitor-chat/lead] insert:', error?.code)
    return err(503, 'Nie udało się zapisać kontaktu. Spróbuj ponownie za chwilę.')
  }

  const notified = await notify(supabase, { ...v.lead, page, afterHours, sessionId }).catch(e => {
    console.error('[visitor-chat/lead] notify:', (e as Error).message?.slice(0, 200))
    return false
  })
  if (notified) await supabase.from('visitor_leads').update({ notified: true }).eq('id', lead.id)

  return NextResponse.json({ success: true, afterHours }, { headers: NO_STORE })
}

async function notify(
  supabase: ReturnType<typeof createServiceRoleClient>,
  l: {
    name: string | null
    email: string | null
    phone: string | null
    message: string | null
    page: string | null
    afterHours: boolean
    sessionId: string | null
  },
): Promise<boolean> {
  if (!emailConfigured()) return false
  const to = await visitorNotifyRecipients(supabase)
  if (!to.length) return false

  let questions: string[] = []
  if (l.sessionId) {
    const { data } = await supabase
      .from('visitor_chat_messages')
      .select('question')
      .eq('session_id', l.sessionId)
      .order('created_at', { ascending: true })
      .limit(10)
    questions = (data ?? []).map(r => r.question as string)
  }
  const rows: [string, string | null][] = [
    ['Imię', l.name],
    ['Telefon', l.phone],
    ['E-mail', l.email],
    ['Wiadomość', l.message],
    ['Strona', l.page],
  ]
  const subject = `Nowy kontakt z czatu MiSKa: ${l.name || l.phone || l.email}`
  const text = [
    `Nowy kontakt z czatu MiSKa na stronie${l.afterHours ? ' (po godzinach pracy)' : ''}.`,
    rows
      .filter(([, v]) => v)
      .map(([k, v]) => `**${k}:** ${v}`)
      .join('\n'),
    questions.length ? `**Pytania gościa w czacie:**\n${questions.map(q => `• ${q}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
  const res = await sendEmail({
    to,
    replyTo: l.email,
    subject,
    text: text.replace(/\*\*/g, ''),
    html: notificationEmailHtml(subject, text, {
      label: 'Otwórz panel superadmina',
      url: `${emailAssetBaseUrl()}/nimda`,
    }),
  })
  return 'id' in res
}
