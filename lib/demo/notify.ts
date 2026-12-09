import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { escapeHtml } from '@/lib/visitor-chat/core'
import { DEMO_INFO, type DemoKind } from '@/lib/demo/kinds'

/** Powiadomienie superadmina o nowym leadzie z demo (wysyłka wewnętrzna, nie z konta demo). */
export async function notifyDemoLead(l: { name: string; email: string; phone: string | null; companyName: string | null; kind: DemoKind; loggedRole?: string }) {
  if (!emailConfigured()) return
  let to = (process.env.DEMO_LEADS_NOTIFY_EMAIL || process.env.VISITOR_LEADS_NOTIFY_EMAIL || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  if (!to.length) {
    const { data } = await createServiceRoleClient().from('users').select('email').eq('role', 'super_admin').limit(3)
    to = (data ?? []).map((r: { email: string }) => r.email).filter(Boolean)
  }
  if (!to.length) return
  const rows = [
    ['Imię i nazwisko', l.name],
    ['E-mail', l.email],
    ['Telefon', l.phone ?? '—'],
    ['Firma', l.companyName ?? '—'],
    ['Wybrane demo', DEMO_INFO[l.kind].title],
    ...(l.loggedRole ? [['Konto w programie', `tak, zalogowany (${l.loggedRole})`]] : []),
  ]
  await sendEmail({
    to,
    subject: `Nowa osoba w demo: ${l.name} (${DEMO_INFO[l.kind].title})`,
    text: rows.map(([k, v]) => `${k}: ${v}`).join('\n'),
    html: `<p>Nowa osoba weszła w demo.</p><table>${rows
      .map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#666">${escapeHtml(k)}</td><td><b>${escapeHtml(v)}</b></td></tr>`)
      .join('')}</table><p>Lista: panel superadmina → Leady z demo.</p>`,
  })
}
