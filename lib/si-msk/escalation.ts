import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { sendOrQueueWhatsApp } from '@/lib/whatsapp/send'
import { adminReplyText } from '@/lib/si-msk/escalation-core'
import { withCompany } from '@/lib/company-link'

const baseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')

/** E-mail do superadminów: nowe pytanie, na które MiSKa nie znała odpowiedzi. Błąd nie psuje odpowiedzi MiSKi. */
export async function notifyAdminsOfQuestion(q: {
  question: string
  companyName?: string | null
  channel: 'app' | 'whatsapp'
}) {
  try {
    if (!emailConfigured()) return
    const supabase = createServiceRoleClient()
    const { data } = await supabase.from('users').select('email').eq('role', 'super_admin')
    const to = [...new Set((data ?? []).map(r => r.email as string | null).filter((e): e is string => !!e))]
    if (!to.length) return
    const text = `MiSKa nie znała odpowiedzi na pytanie${q.companyName ? ` z firmy ${q.companyName}` : ''} (${q.channel === 'whatsapp' ? 'WhatsApp' : 'aplikacja'}):\n\n„${q.question.slice(0, 1000)}”\n\nOdpowiedź wyślesz w panelu superadmina – wróci automatycznie do użytkownika.`
    const res = await sendEmail({
      to,
      subject: 'MiSKa: pytanie do administracji',
      text,
      html: notificationEmailHtml('MiSKa: pytanie do administracji', text, {
        label: 'Odpowiedz w panelu',
        url: `${baseUrl()}/nimda/si-msk?filter=questions`,
      }),
    })
    if ('error' in res) console.error('[si-msk/escalation] e-mail do administracji:', res.error)
  } catch (e) {
    console.error('[si-msk/escalation] powiadomienie administracji:', (e as Error).message)
  }
}

export interface ReplyDelivery {
  app: boolean
  email: boolean
  whatsapp: 'sent' | 'queued' | 'window_closed' | 'failed' | null
}

/** Odpowiedź superadmina wraca do pytającego: dzwonek w aplikacji, e-mail i WhatsApp (gdy pytał przez WhatsApp). */
export async function deliverAdminReply(
  row: {
    id: string
    company_id: string
    user_id: string | null
    question: string
    channel: string | null
    phone: string | null
  },
  reply: string,
): Promise<ReplyDelivery> {
  const supabase = createServiceRoleClient()
  const body = adminReplyText(row.question, reply)
  const delivery: ReplyDelivery = { app: false, email: false, whatsapp: null }

  const { error } = await supabase.from('client_notifications').insert({
    company_id: row.company_id,
    user_id: row.user_id,
    assigned_to: row.user_id,
    title: 'Odpowiedź administracji na pytanie do MiSKi',
    body,
    type: 'system',
    status: 'unread',
    metadata: { kind: 'miska_admin_reply', answer_id: row.id, link: '/si-msk' },
  })
  if (error) console.error('[si-msk/escalation] powiadomienie:', error.message)
  else delivery.app = true

  type Person = { email: string | null; name: string | null }
  const user: Person | null = row.user_id
    ? (((await supabase.from('users').select('email, name').eq('id', row.user_id).maybeSingle())
        .data as Person | null) ?? null)
    : null

  if (row.channel === 'whatsapp' && row.phone) {
    // Poza oknem 24 h idzie szablon „mamy odpowiedź na Twoje pytanie”, a treść po kliknięciu lub odpowiedzi
    const r = await sendOrQueueWhatsApp({
      to: row.phone,
      body,
      companyId: row.company_id,
      userName: user?.name ?? null,
      action: 'admin_reply',
      template: 'adminAnswer',
    })
    delivery.whatsapp = !r.ok ? (r.queued ? 'window_closed' : 'failed') : r.queued ? 'queued' : 'sent'
  }

  if (user?.email && emailConfigured()) {
    const res = await sendEmail({
      to: [user.email],
      subject: 'Odpowiedź na Twoje pytanie do MiSKi',
      text: body,
      html: notificationEmailHtml('Odpowiedź na Twoje pytanie do MiSKi', body, {
        label: 'Otwórz MiSKę',
        url: withCompany(`${baseUrl()}/si-msk`, row.company_id),
      }),
    })
    delivery.email = !('error' in res)
    if ('error' in res) console.error('[si-msk/escalation] e-mail do użytkownika:', res.error)
  }
  return delivery
}
