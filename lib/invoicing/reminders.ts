import { demoCompanySet } from '@/lib/demo/guard'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured } from '@/lib/email/send'
import {
  appBaseUrl,
  companyTemplates,
  daysBetween,
  ensureShareToken,
  renderTemplate,
  withPaymentLine,
  sendInvoiceMessage,
  templateVars,
} from './invoice-email'

/**
 * Automatyczne przypomnienia o płatności (uruchamiane codziennie przez /api/cron/daily).
 * Dla firm z włączonymi przypomnieniami: X dni przed terminem i w wybrane dni po terminie,
 * tylko faktury wystawione, niezapłacone, z e-mailem nabywcy. Najwyżej jedno przypomnienie dziennie.
 */
export async function runPaymentReminders(deadline: number, today = new Date().toISOString().slice(0, 10)) {
  const out = { companies: 0, sent: 0, failed: 0, skipped: '' }
  if (!emailConfigured()) {
    out.skipped = 'e-mail nie jest skonfigurowany'
    return out
  }
  const supabase = createServiceRoleClient()
  const { data: settings } = await supabase
    .from('invoice_settings')
    .select('company_id, reminder_before_days, reminder_after_days')
    .eq('reminders_enabled', true)
  // Firmy demo: przypomnień do nabywców nie wysyłamy
  const demo = await demoCompanySet((settings ?? []).map(r => r.company_id as string))
  for (const s of settings ?? []) {
    if (Date.now() > deadline) break
    if (demo.has(s.company_id as string)) continue
    out.companies++
    const before = Number(s.reminder_before_days ?? 0)
    const after = ((s.reminder_after_days ?? []) as number[]).map(Number).filter(n => n > 0)
    const { data: invoices } = await supabase
      .from('sales_invoices')
      .select('*')
      .eq('company_id', s.company_id)
      .eq('status', 'issued')
      .neq('kind', 'PRO')
      .neq('payment_status', 'paid')
      .eq('reminders_disabled', false)
      .not('buyer_email', 'is', null)
      .not('due_date', 'is', null)
      .gte('due_date', addDays(today, -400))
      .lte('due_date', addDays(today, Math.max(before, 0)))
      .limit(300)
    if (!invoices?.length) continue
    const tpl = await companyTemplates(String(s.company_id))
    for (const inv of invoices) {
      if (Date.now() > deadline) break
      if (inv.kind === 'KOR' && Number(inv.gross_total) <= 0) continue
      if (inv.last_reminder_at && String(inv.last_reminder_at).slice(0, 10) === today) continue
      // Zapłacona poza kaucją gwarancyjną: o kaucję przypomina osobny mechanizm
      const retention = Number(inv.retention_amount ?? 0)
      if (retention > 0 && Number(inv.paid_amount ?? 0) >= Number(inv.gross_total) - retention - 0.005) continue
      const d = daysBetween(String(inv.due_date), today) // ujemne = przed terminem
      const due = before > 0 && d === -before
      const overdue = d > 0 && after.includes(d)
      if (!due && !overdue) continue
      const token = await ensureShareToken(inv.id)
      const link = `${appBaseUrl()}/f/${token}`
      const vars = await templateVars(inv, link, today)
      const r = await sendInvoiceMessage({
        invoice: inv,
        kind: 'reminder',
        to: String(inv.buyer_email).split(/[\s,;]+/).filter(Boolean),
        cc: tpl.copyToSelf && tpl.sellerEmail ? [tpl.sellerEmail] : [],
        subject: renderTemplate(tpl.reminder.subject, vars),
        body: withPaymentLine(renderTemplate(tpl.reminder.body, vars), vars),
        link,
        replyTo: tpl.replyTo,
        userId: 'cron',
      })
      if (r.ok) out.sent++
      else out.failed++
    }
  }
  return out
}

function addDays(iso: string, n: number) {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
