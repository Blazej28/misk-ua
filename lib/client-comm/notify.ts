import { appBaseUrl } from '@/lib/email/signature'
import { ensureShareToken } from '@/lib/invoicing/invoice-email'
import { CC_COUNTRY } from './country'
import {
  contractorKey as keyOf,
  eventDedupeKey,
  renderTemplate,
  type CommChannel,
  type CommEvent,
  type TemplateVars,
} from './core'
import { sendCustomerMessage, type Attachment, type SendOutput } from './send'
import { companyName, db, getContact, getTemplates, isMissingTable } from './server'
import { CC_T } from './texts'

/**
 * Powiadomienia klientów o zdarzeniach (28C): zlecenie przyjęte, gotowe do odbioru, faktura wystawiona, termin płatności…
 * Treść z szablonu firmy (zmienne {{name}}, {{company}}, {{order}}, {{vehicle}}, {{amount}}, {{date}}, {{address}}, {{link}}).
 * To samo zdarzenie (zdarzenie + klient + zlecenie/faktura) wychodzi tylko raz – unikalny dedupe_key w bazie.
 */

export interface PrepareInput {
  companyId: string
  event: CommEvent
  contractorKey: string
  contractorName?: string | null
  vars?: TemplateVars
  refType?: string | null
  refId?: string | null
  refLabel?: string | null
  /** Rozróżnia powtórzenia tego samego zdarzenia, gdy mają sens (np. nowy termin płatności) */
  extra?: string | null
}

export async function prepareEvent(p: PrepareInput) {
  const [templates, company, contact] = await Promise.all([
    getTemplates(p.companyId),
    companyName(p.companyId),
    getContact(p.companyId, p.contractorKey),
  ])
  const t = templates[p.event]
  const vars: TemplateVars = { company, name: contact?.name || p.contractorName || '', ...p.vars }
  if (!vars.order && p.refType === 'order' && p.refLabel) vars.order = p.refLabel
  if (!vars.vehicle && p.refType === 'vehicle' && p.refLabel) vars.vehicle = p.refLabel
  if (!vars.link && p.refType === 'invoice' && p.refId) {
    const tok = await ensureShareToken(p.refId, p.companyId, { renew: true }).catch(() => null)
    if (tok) vars.link = `${appBaseUrl()}/f/${tok}`
  }
  const { text, missing } = renderTemplate(t.body, vars)
  return {
    template: t,
    text,
    missing,
    vars,
    dedupeKey: eventDedupeKey({
      event: p.event,
      contractorKey: p.contractorKey,
      refType: p.refType,
      refId: p.refId,
      refLabel: p.refLabel,
      extra: p.extra,
    }),
    contact,
  }
}

/**
 * Wysyła powiadomienie o zdarzeniu.
 *  - approvedByActor: pracownik zobaczył podgląd i kliknął „Wyślij” (to jest zatwierdzenie),
 *  - z automatu (cron): szablon „automatycznie” wysyła od razu, inaczej wiadomość czeka w „Do zatwierdzenia”.
 */
export async function notifyEvent(
  p: PrepareInput & {
    text?: string | null
    channel?: CommChannel | null
    attachments?: Attachment[]
    actor?: { id: string; name?: string | null } | null
    approvedByActor?: boolean
  },
): Promise<SendOutput | { status: 'skipped'; reason: string }> {
  const prep = await prepareEvent(p)
  if (!prep.template.active) return { status: 'skipped', reason: 'inactive' }
  const requireApproval = !p.approvedByActor && !prep.template.auto
  return sendCustomerMessage({
    companyId: p.companyId,
    to: { contractorKey: p.contractorKey, name: p.contractorName ?? null },
    channel: p.channel ?? prep.template.channel ?? null,
    text: (p.text ?? prep.text).trim(),
    purpose: 'notification',
    event: p.event,
    dedupeKey: prep.dedupeKey,
    refType: p.refType,
    refId: p.refId,
    refLabel: p.refLabel,
    actor: p.actor ?? null,
    attachments: p.attachments,
    waTemplate: prep.template.wa_template ? { name: prep.template.wa_template } : null,
    requireApproval,
  })
}

const fmtAmount = (v: unknown, cur?: string | null) =>
  `${Number(v ?? 0).toLocaleString(CC_COUNTRY.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur || CC_COUNTRY.currency}`
const fmtDate = (d: string | null | undefined) =>
  d ? new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString(CC_COUNTRY.locale) : ''

/** Ile dni przed terminem płatności przypominamy. */
export const PAYMENT_DUE_DAYS = 3

/**
 * Cron: faktura wystawiona i zbliżający się termin płatności – tylko dla firm, które ZAPISAŁY szablon tego
 * zdarzenia (świadomy wybór w ustawieniach), i tylko dla klientów z numerem/e-mailem w kartotece.
 */
export async function runEventCron(
  deadline: number,
): Promise<{ checked: number; sent: number; pending: number; manual: number }> {
  const d = db()
  const stats = { checked: 0, sent: 0, pending: 0, manual: 0 }
  const { data: tpl, error } = await d
    .from('customer_msg_templates')
    .select('company_id, event')
    .in('event', ['invoice_issued', 'payment_due'])
    .eq('active', true)
  if (error) {
    if (!isMissingTable(error.message)) console.error('[client-comm/cron] szablony:', error.message)
    return stats
  }
  const dueDay = new Date(Date.now() + PAYMENT_DUE_DAYS * 86400_000).toISOString().slice(0, 10)
  const since = new Date(Date.now() - 2 * 86400_000).toISOString()
  for (const t of tpl ?? []) {
    if (Date.now() > deadline) break
    const companyId = String(t.company_id)
    let q = d
      .from('sales_invoices')
      .select(
        'id, number, buyer_name, buyer_nip, buyer_tax_id, buyer_email, gross_total, currency, due_date, payment_status, status, created_at',
      )
      .eq('company_id', companyId)
      .eq('status', 'issued')
      .limit(200)
    q =
      t.event === 'invoice_issued' ? q.gte('created_at', since) : q.eq('due_date', dueDay).neq('payment_status', 'paid')
    const { data: invoices } = await q
    for (const inv of invoices ?? []) {
      if (Date.now() > deadline) break
      const key = keyOf({ nip: inv.buyer_nip, taxId: inv.buyer_tax_id, name: inv.buyer_name })
      if (!key) continue
      const contact = await getContact(companyId, key)
      if (!contact || (!contact.phone && !contact.email)) continue
      stats.checked++
      const r = await notifyEvent({
        companyId,
        event: t.event as CommEvent,
        contractorKey: key,
        contractorName: inv.buyer_name,
        refType: 'invoice',
        refId: String(inv.id),
        refLabel: inv.number ? `${CC_T.refInvoice} ${inv.number}` : null,
        extra: t.event === 'payment_due' ? String(inv.due_date) : null,
        vars: {
          amount: fmtAmount(inv.gross_total, inv.currency),
          date: fmtDate(inv.due_date),
          order: inv.number ?? '',
        },
      })
      if (r.status === 'sent') stats.sent++
      else if (r.status === 'pending_approval') stats.pending++
      else if (r.status === 'manual') stats.manual++
    }
  }
  return stats
}
