import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { cleanPage, cleanSessionId, clientIp, escapeHtml, hashIp, isOfficeHours, validateLead, VISITOR_LIMITS } from '@/lib/visitor-chat/core'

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
  const recent = await supabase.from('visitor_leads').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', hourAgo)
  if (recent.error) return err(503, 'Formularz nie jest jeszcze włączony')
  if ((recent.count ?? 0) >= VISITOR_LIMITS.leadsPerIpPerHour) return err(429, 'Kontakt został już zapisany. Odezwiemy się wkrótce.')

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
  l: { name: string | null; email: string | null; phone: string | null; message: string | null; page: string | null; afterHours: boolean; sessionId: string | null },
): Promise<boolean> {
  if (!emailConfigured()) return false
  let to = (process.env.VISITOR_LEADS_NOTIFY_EMAIL ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  if (!to.length) {
    const { data } = await supabase.from('users').select('email').eq('role', 'super_admin').limit(5)
    to = (data ?? []).map(u => u.email as string).filter(Boolean)
  }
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
  const html = `<p>Nowy kontakt z czatu MiSKA na stronie${l.afterHours ? ' (po godzinach pracy)' : ''}.</p>
<table cellpadding="4">${rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td><b>${k}</b></td><td>${escapeHtml(v!)}</td></tr>`)
    .join('')}</table>
${questions.length ? `<p><b>Pytania gościa w czacie:</b></p><ul>${questions.map(q => `<li>${escapeHtml(q)}</li>`).join('')}</ul>` : ''}
<p>Wszystkie kontakty: panel superadmina → Czat na stronie.</p>`
  const res = await sendEmail({
    to,
    replyTo: l.email,
    subject: `Nowy kontakt z czatu MiSKA: ${l.name || l.phone || l.email}`,
    html,
  })
  return 'id' in res
}
