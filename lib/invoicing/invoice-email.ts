import { unverifiedBlock } from '@/lib/company-verify/server'
import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendEmail, type EmailAttachment } from '@/lib/email/send'
import { brandedFrom, companyEmailHtml } from '@/lib/email/brand-layout'
import { formatMoney } from './calc'
import { formatAccount } from './validators'
import { amountDue, showPaymentLink, type PaymentInvoice } from './payment-link'
import { shareLinkExpired, shareLinkExpiry } from './share-link'
import { todayInCountry } from '@/lib/today'

/**
 * E-maile z fakturą i przypomnienia o płatności: szablony ze zmiennymi,
 * publiczny link do faktury, zapis historii w invoice_emails.
 */

export type EmailKind = 'invoice' | 'reminder' | 'demand'

export const DEFAULT_TEMPLATES: Record<EmailKind, { subject: string; body: string }> = {
  invoice: {
    subject: 'Рахунок {numer} від {sprzedawca}',
    body:
      'Добрий день!\n\nУ вкладенні надсилаю рахунок {numer} від {data} на суму {kwota}.\n' +
      'Строк оплати: {termin}.{konto_linia}\n\nПереглянути і роздрукувати рахунок можна тут: {link}\n\nЗ повагою\n{sprzedawca}',
  },
  reminder: {
    subject: 'Нагадування про оплату рахунку {numer}',
    body:
      'Добрий день!\n\nНагадую про оплату рахунку {numer} від {data} на суму {do_zaplaty}, ' +
      'строк оплати {termin}{po_terminie}.{konto_linia}\n\nРахунок: {link}\n\n' +
      'Якщо ви вже оплатили, не звертайте уваги на цей лист.\n\nЗ повагою\n{sprzedawca}',
  },
  demand: {
    subject: 'Вимога про оплату – рахунок {numer}',
    body:
      'Добрий день!\n\nВимагаю сплатити {do_zaplaty} за рахунком {numer} від {data}, ' +
      'строк оплати якого минув {termin} ({dni_po_terminie} дн. тому).{konto_linia}\n\n' +
      'Прошу сплатити протягом 7 днів після отримання вимоги. Якщо оплати не буде, справу передадуть до суду, ' +
      'а до суми боргу додадуть інфляційні втрати і 3% річних (ст. 625 Цивільного кодексу України).\n\nРахунок: {link}\n\nЗ повагою\n{sprzedawca}',
  },
}

export const TEMPLATE_VARIABLES = [
  ['{numer}', 'номер рахунку'],
  ['{data}', 'дата виставлення'],
  ['{kwota}', 'сума з ПДВ'],
  ['{do_zaplaty}', 'залишок до оплати'],
  ['{termin}', 'строк оплати'],
  ['{dni_po_terminie}', 'кількість днів прострочення'],
  ['{nabywca}', 'назва покупця'],
  ['{sprzedawca}', 'назва продавця'],
  ['{konto}', 'номер рахунку в банку'],
  ['{link}', 'посилання на рахунок'],
  ['{link_platnosci}', 'посилання «Оплатити» (якщо в рахунку позначено «Додати посилання на оплату»)'],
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

/**
 * Token publicznego linku (tworzony przy pierwszym użyciu; wygasły zastępowany nowym). renew: udostępnienie
 * albo wysyłka (e-mail, przypomnienie) przedłuża ważny link o 180 dni od dziś; sam podgląd nie.
 */
/** companyId obowiązkowe: link powstaje tylko dla faktury tej firmy (id faktury bywa z przeglądarki). */
export async function ensureShareToken(
  invoiceId: string,
  companyId: string,
  opts: { renew?: boolean } = {},
): Promise<string | null> {
  if (!companyId) return null
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('sales_invoices')
    .select('share_token, share_token_expires_at, payment_status, issue_date')
    .eq('id', invoiceId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!data) return null
  const old = (data.share_token as string | null) ?? null
  if (old && !shareLinkExpired(data)) {
    if (!opts.renew) return old
    const renewed = shareLinkExpiry(data.issue_date as string | null)
    if (!data.share_token_expires_at || Date.parse(String(data.share_token_expires_at)) < Date.parse(renewed))
      await supabase
        .from('sales_invoices')
        .update({ share_token_expires_at: renewed })
        .eq('id', invoiceId)
        .eq('company_id', companyId)
        .eq('share_token', old)
    return old
  }
  const token = crypto.randomBytes(18).toString('base64url')
  let q = supabase
    .from('sales_invoices')
    .update({ share_token: token, share_token_expires_at: shareLinkExpiry(data.issue_date as string | null) })
    .eq('id', invoiceId)
    .eq('company_id', companyId)
  q = old ? q.eq('share_token', old) : q.is('share_token', null)
  const { error } = await q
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
  corrections_total?: number | string | null
  paid_amount: number | string | null
  buyer_name: string | null
  bank_account: string | null
  seller: { name?: string } | null
}

export async function templateVars(inv: Inv, link: string, today = todayInCountry()) {
  const gross = Number(inv.gross_total)
  const due = amountDue(inv as unknown as PaymentInvoice, today)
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
    po_terminie: overdue > 0 ? ` (${overdue} дн. прострочення)` : '',
    nabywca: inv.buyer_name ?? '',
    sprzedawca: inv.seller?.name ?? '',
    konto: account,
    konto_linia:
      (account ? `\nРахунок IBAN: ${account}` : '') +
      (payUrl ? `\nОплатити швидко (QR-код для переказу): ${payUrl}` : ''),
    link,
    link_platnosci: payUrl,
  }
}

/** Własny szablon bez {konto_linia} / {link_platnosci}: link „Zapłać” dopisujemy na końcu treści. */
export function withPaymentLine(body: string, vars: { link_platnosci?: string }): string {
  const url = vars.link_platnosci
  if (!url || body.includes(url)) return body
  return `${body.trimEnd()}\n\nОплатити швидко (QR-код для переказу): ${url}`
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
  // niepotwierdzona firma nie wysyła faktur ani przypomnień do kontrahentów
  const blocked = await unverifiedBlock(inv.company_id, 'send')
  if (blocked) return { ok: false, error: blocked }
  const attachments: EmailAttachment[] = []
  // E-faktura wysłana do KSeF: dołączamy jej XML (ten sam, którego skrót jest w KSeF)
  const { data: x } = await supabase
    .from('sales_invoices')
    .select('xml_content, ksef_status')
    .eq('id', inv.id)
    .maybeSingle()
  if (x?.xml_content && x.ksef_status === 'accepted') {
    attachments.push({
      filename: `${(inv.number ?? 'faktura').replace(/[^\w.-]+/g, '_')}.xml`,
      content: Buffer.from(String(x.xml_content), 'utf8').toString('base64'),
    })
  }
  const res = await sendEmail({
    from: inv.seller?.name ? brandedFrom(inv.seller.name) : undefined,
    to: opts.to,
    cc: opts.cc,
    replyTo: opts.replyTo,
    subject: opts.subject,
    text: opts.body,
    html: companyEmailHtml(inv.seller?.name ?? '', opts.body, { label: 'Переглянути рахунок', url: opts.link }),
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
