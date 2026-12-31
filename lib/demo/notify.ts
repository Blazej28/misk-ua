import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { emailAssetBaseUrl, notificationEmailHtml } from '@/lib/email/brand-layout'
import { DEMO_INFO, type DemoKind } from '@/lib/demo/kinds'

/** Powiadomienie superadmina o nowym leadzie z demo (wysyłka wewnętrzna, nie z konta demo). */
export async function notifyDemoLead(l: {
  name: string
  email: string
  phone: string | null
  companyName: string | null
  kind: DemoKind
  loggedRole?: string
  /** Czym się zajmuje i czego potrzebuje (opis własnymi słowami) */
  needs?: string | null
  /** Prośba o telefon z okienka w demo: kiedy dzwonić */
  callTime?: string | null
}) {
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
  const title = l.callTime ? 'Prośba o telefon z demo' : 'Nowa osoba w demo'
  const rows = [
    ['Imię i nazwisko', l.name],
    ['E-mail', l.email],
    ['Telefon', l.phone ?? '—'],
    ['Firma', l.companyName ?? '—'],
    ['Wybrane demo', DEMO_INFO[l.kind].title],
    ...(l.callTime ? [['Kiedy dzwonić', l.callTime]] : []),
    ...(l.needs ? [['Czym się zajmuje, czego potrzebuje', l.needs]] : []),
    ...(l.loggedRole ? [['Konto w programie', `tak, zalogowany (${l.loggedRole})`]] : []),
  ]
  const res = await sendEmail({
    to,
    teamNotice: true,
    subject: `${title}: ${l.name} (${DEMO_INFO[l.kind].title})`,
    text: rows.map(([k, v]) => `${k}: ${v}`).join('\n'),
    html: notificationEmailHtml(`${title}: ${l.name}`, rows.map(([k, v]) => `**${k}:** ${v}`).join('\n'), {
      label: 'Otwórz „Leady z demo”',
      url: `${emailAssetBaseUrl()}/nimda/leady-demo`,
    }),
  })
  if ('error' in res) console.error('[demo/notify]', res.error)
}
