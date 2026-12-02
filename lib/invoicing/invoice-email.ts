import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendEmail, textToHtml, type EmailAttachment } from '@/lib/email/send'
import { formatMoney } from './calc'
import { formatAccount } from './validators'
import { showPaymentLink, type PaymentInvoice } from './payment-link'

/**
 * E-maile z fakturą i przypomnienia o płatności: szablony ze zmiennymi,
 * publiczny link do faktury, zapis historii w invoice_emails.
 */

export type EmailKind = 'invoice' | 'reminder' | 'demand'

export const DEFAULT_TEMPLATES: Record<EmailKind, { subject: string; body: string }> = {
  invoice: {
    subject: 'Faktura {numer} od {sprzedawca}',
    body:
      'Dzień dobry,\n\nw załączeniu przesyłam fakturę {numer} z dnia {data} na kwotę {kwota}.\n' +
      'Termin płatności: {termin}.{konto_linia}\n\nFakturę można zobaczyć i wydrukować tutaj: {link}\n\nPozdrawiam\n{sprzedawca}',
  },
  reminder: {
    subject: 'Przypomnienie o płatności za fakturę {numer}',
    body:
      'Dzień dobry,\n\nuprzejmie przypominam o płatności za fakturę {numer} z dnia {data} na kwotę {do_zaplaty}, ' +
      'z terminem płatności {termin}{po_terminie}.{konto_linia}\n\nFaktura: {link}\n\n' +
      'Jeśli płatność została już wykonana, proszę zignorować tę wiadomość.\n\nPozdrawiam\n{sprzedawca}',
  },
  demand: {
    subject: 'Wezwanie do zapłaty – faktura {numer}',
    body:
      'Dzień dobry,\n\nwzywam do zapłaty kwoty {do_zaplaty} wynikającej z faktury {numer} z dnia {data}, ' +
      'której termin płatności minął {termin} ({dni_po_terminie} dni temu).{konto_linia}\n\n' +
      'Proszę o wpłatę w terminie 7 dni od otrzymania wezwania. W przypadku braku wpłaty sprawa zostanie skierowana na drogę postępowania sądowego, ' +
      'a do kwoty należności zostaną doliczone odsetki ustawowe za opóźnienie w transakcjach handlowych.\n\nFaktura: {link}\n\nZ poważaniem\n{sprzedawca}',
  },
}

export const TEMPLATE_VARIABLES = [
  ['{numer}', 'numer faktury'],
  ['{data}', 'data wystawienia'],
  ['{kwota}', 'kwota brutto'],
  ['{do_zaplaty}', 'kwota pozostała do zapłaty'],
  ['{termin}', 'termin płatności'],
  ['{dni_po_terminie}', 'liczba dni po terminie'],
  ['{nabywca}', 'nazwa nabywcy'],
  ['{sprzedawca}', 'nazwa sprzedawcy'],
  ['{konto}', 'numer konta'],
  ['{link}', 'link do podglądu faktury'],
  ['{link_platnosci}', 'link „Zapłać” (gdy na fakturze zaznaczono „Dodaj link do płatności”)'],
] as const

export function renderTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{([a-z_]+)\}/g, (m, k) => (k in vars ? vars[k] : m))
}

export function appBaseUrl(fallback?: string | null): string {
  return (process.env.NEXT_PUBLIC_APP_URL || fallback || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso + 'T12:00:00Z') - Date.parse(fromIso + 'T12:00:00Z')) / 86_400_000)
}

/** Token publicznego linku (tworzony przy pierwszym użyciu). */
export async function ensureShareToken(invoiceId: string): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('sales_invoices').select('share_token').eq('id', invoiceId).maybeSingle()
  if (!data) return null
  if (data.share_token) return data.share_token as string
  const token = crypto.randomBytes(18).toString('base64url')
  const { error } = await supabase.from('sales_invoices').update({ share_token: token }).eq('id', invoiceId).is('share_token', null)
  if (error) return null
  const { data: again } = await supabase.from('sales_invoices').select('share_token').eq('id', invoiceId).maybeSingle()
  return (again?.share_token as string) ?? token
}

type Inv = Record<string, unknown> & {
  id: string
  company_id: string
  number: string | null
  issue_date: string
  due_date: string | null
  currency: string
  gross_total: number | string
  paid_amount: number | string | null
  buyer_name: string | null
  bank_account: string | null
  seller: { name?: string } | null
}

export async function templateVars(inv: Inv, link: string, today = new Date().toISOString().slice(0, 10)) {
  const gross = Number(inv.gross_total)
  const due = Math.max(0, Math.round((gross - Number(inv.paid_amount ?? 0)) * 100) / 100)
  const overdue = inv.due_date ? Math.max(0, daysBetween(inv.due_date, today)) : 0
  const account = inv.bank_account ? formatAccount(inv.bank_account) : ''
  // Link „Zapłać”: strona z danymi do przelewu i kodem QR (/f/[token]/zaplac)
  const payUrl = link && showPaymentLink(inv as unknown as PaymentInvoice) ? `${link}/zaplac` : ''
  return {
    numer: inv.number ?? '',
    data: inv.issue_date,
    kwota: formatMoney(gross, inv.currency),
    do_zaplaty: formatMoney(due, inv.currency),
    termin: inv.due_date ?? '—',
    dni_po_terminie: String(overdue),
    po_terminie: overdue > 0 ? ` (${overdue} dni po terminie)` : '',
    nabywca: inv.buyer_name ?? '',
    sprzedawca: inv.seller?.name ?? '',
    konto: account,
    konto_linia: (account ? `\nNumer konta: ${account}` : '') + (payUrl ? `\nZapłać szybko (kod QR do przelewu): ${payUrl}` : ''),
    link,
    link_platnosci: payUrl,
  }
}

/** Własny szablon bez {konto_linia} / {link_platnosci}: link „Zapłać” dopisujemy na końcu treści. */
export function withPaymentLine(body: string, vars: { link_platnosci?: string }): string {
  const url = vars.link_platnosci
  if (!url || body.includes(url)) return body
  return `${body.trimEnd()}\n\nZapłać szybko (kod QR do przelewu): ${url}`
}

/** Szablony firmy (z invoice_settings) z domyślnymi na brakujące pola. */
export async function companyTemplates(companyId: string) {
  const supabase = createServiceRoleClient()
  const { data: s } = await supabase.from('invoice_settings').select('*').eq('company_id', companyId).maybeSingle()
  const st = (s ?? {}) as Record<string, unknown>
  const pick = (v: unknown, d: string) => (typeof v === 'string' && v.trim() ? v : d)
  return {
    settings: st,
    invoice: {
      subject: pick(st.email_subject, DEFAULT_TEMPLATES.invoice.subject),
      body: pick(st.email_body, DEFAULT_TEMPLATES.invoice.body),
    },
    reminder: {
      subject: pick(st.reminder_subject, DEFAULT_TEMPLATES.reminder.subject),
      body: pick(st.reminder_body, DEFAULT_TEMPLATES.reminder.body),
    },
    demand: DEFAULT_TEMPLATES.demand,
    replyTo: (st.email_reply_to as string | null) || (st.seller_email as string | null) || null,
    copyToSelf: !!st.email_copy_to_self,
    sellerEmail: (st.seller_email as string | null) ?? null,
  }
}

/** Wysyła wiadomość dotyczącą faktury i zapisuje ją w historii. */
export async function sendInvoiceMessage(opts: {
  invoice: Inv
  kind: EmailKind
  to: string[]
  cc?: string[]
  subject: string
  body: string
  link: string
  replyTo?: string | null
  userId?: string | null
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = createServiceRoleClient()
  const inv = opts.invoice
  const attachments: EmailAttachment[] = []
  // E-faktura wysłana do KSeF: dołączamy jej XML (ten sam, którego skrót jest w KSeF)
  const { data: x } = await supabase.from('sales_invoices').select('xml_content, ksef_status').eq('id', inv.id).maybeSingle()
  if (x?.xml_content && x.ksef_status === 'accepted') {
    attachments.push({
      filename: `${(inv.number ?? 'faktura').replace(/[^\w.-]+/g, '_')}.xml`,
      content: Buffer.from(String(x.xml_content), 'utf8').toString('base64'),
    })
  }
  const res = await sendEmail({
    to: opts.to,
    cc: opts.cc,
    replyTo: opts.replyTo,
    subject: opts.subject,
    text: opts.body,
    html: textToHtml(opts.body, { label: 'Zobacz fakturę', url: opts.link }),
    attachments,
  })
  const ok = 'id' in res
  await supabase.from('invoice_emails').insert({
    company_id: inv.company_id,
    invoice_id: inv.id,
    kind: opts.kind,
    to_email: opts.to.join(', '),
    cc: opts.cc?.join(', ') || null,
    subject: opts.subject,
    body: opts.body,
    status: ok ? 'sent' : 'failed',
    provider_id: ok ? res.id : null,
    error: ok ? null : res.error,
    created_by: opts.userId ?? null,
  })
  if (!ok) return { ok: false, error: res.error }
  const now = new Date().toISOString()
  const patch: Record<string, unknown> =
    opts.kind === 'invoice'
      ? { last_emailed_at: now }
      : { last_reminder_at: now, reminders_sent: Number(inv.reminders_sent ?? 0) + 1 }
  await supabase.from('sales_invoices').update(patch).eq('id', inv.id)
  return { ok: true, id: res.id }
}
