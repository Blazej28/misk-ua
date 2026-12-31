import { leftToPay } from '@/lib/invoicing/due'
import { outOfTime } from '@/lib/cron/partial'
import { fetchAllByKey } from '@/lib/supabase/fetch-all'
import { demoCompanySet } from '@/lib/demo/guard'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { withCorrectionLinks } from './correction-links'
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
import { isCorrectionKind } from './kinds'
import { todayInCountry } from '@/lib/today'

/** Tyle dni po progu przypomnienie jeszcze wychodzi, gdy przebieg w dniu progu się nie odbył albo zabrakło mu czasu. */
export const REMINDER_CATCH_UP_DAYS = 3

/**
 * Próg przypomnienia, który obowiązuje dziś (dni od terminu, ujemne = przed terminem), albo null. Dawniej liczył się
 * tylko dokładny dzień, więc pominięty przebieg oznaczał, że przypomnienie nie wychodziło nigdy (audyt 29.12.2026).
 */
export function reminderStep(d: number, before: number, after: readonly number[]): number | null {
  const steps = [...(before > 0 ? [-before] : []), ...after.filter(n => n > 0)].filter(t => t <= d)
  if (!steps.length) return null
  const step = Math.max(...steps)
  if (d - step > REMINDER_CATCH_UP_DAYS) return null
  // przypomnienie „przed terminem” nadrabiamy najdalej w dniu terminu
  return step < 0 && d > 0 ? null : step
}

/**
 * Automatyczne przypomnienia o płatności (uruchamiane codziennie przez /api/cron/daily).
 * Dla firm z włączonymi przypomnieniami: X dni przed terminem i w wybrane dni po terminie,
 * tylko faktury wystawione, niezapłacone, z e-mailem nabywcy. Najwyżej jedno przypomnienie na próg; pominięte wychodzi
 * w ciągu REMINDER_CATCH_UP_DAYS dni. Błąd jednej firmy nie zatrzymuje pozostałych.
 */
export async function runPaymentReminders(deadline: number, today = todayInCountry()) {
  const out = { companies: 0, sent: 0, failed: 0, skipped: '' }
  if (!emailConfigured()) {
    out.skipped = 'e-mail nie jest skonfigurowany'
    return out
  }
  const supabase = createServiceRoleClient()
  const settings = await fetchAllByKey<{
    company_id: string
    reminder_before_days: number | null
    reminder_after_days: number[] | null
  }>((after, size) => {
    const q = supabase
      .from('invoice_settings')
      .select('company_id, reminder_before_days, reminder_after_days')
      .eq('reminders_enabled', true)
      .order('company_id')
      .limit(size)
    return after ? q.gt('company_id', after) : q
  }, 'company_id')
  // Firmy demo: przypomnień do nabywców nie wysyłamy
  const demo = await demoCompanySet(settings.map(r => r.company_id))
  const remindCompany = async (s: (typeof settings)[number]) => {
    const before = Number(s.reminder_before_days ?? 0)
    const after = ((s.reminder_after_days ?? []) as number[]).map(Number).filter(n => n > 0)
    // Wszystkie strony: przy limicie bez kolejności firma z setkami zaległych faktur dostawała przypomnienia do części
    const invoices = await fetchAllByKey((afterId, size) => {
      const q = supabase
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
        .order('id')
        .limit(size)
      return afterId ? q.gt('id', afterId) : q
    }, 'id')
    if (!invoices.length) return
    // Faktura skorygowana do zera: nie ma czego płacić, więc bez przypomnienia
    const zeroed = new Set(
      (await withCorrectionLinks(supabase, String(s.company_id), invoices))
        .filter(r => r.corrected_to_zero)
        .map(r => r.id),
    )
    const tpl = await companyTemplates(String(s.company_id))
    for (const inv of invoices) {
      if (Date.now() > deadline) break
      if (isCorrectionKind(inv.kind) && Number(inv.gross_total) <= 0) continue
      if (zeroed.has(inv.id)) continue
      // Dzień przypomnienia w kraju wersji, jak `today` (w bazie jest chwila w UTC)
      const lastDay = inv.last_reminder_at ? todayInCountry(new Date(String(inv.last_reminder_at))) : null
      if (lastDay === today) continue
      // Zapłacona poza kaucją gwarancyjną: o kaucję przypomina osobny mechanizm
      const retention = Number(inv.retention_amount ?? 0)
      if (retention > 0 && leftToPay(inv) <= retention + 0.005) continue
      const d = daysBetween(String(inv.due_date), today) // ujemne = przed terminem
      const step = reminderStep(d, before, after)
      if (step === null) continue
      // Od dnia progu już wyszło przypomnienie (z automatu albo wysłane ręcznie)
      if (lastDay && lastDay >= addDays(today, step - d)) continue
      const token = await ensureShareToken(inv.id, String(s.company_id), { renew: true })
      const link = `${appBaseUrl()}/f/${token}`
      const vars = await templateVars(inv, link, today)
      const r = await sendInvoiceMessage({
        invoice: inv,
        kind: 'reminder',
        to: String(inv.buyer_email)
          .split(/[\s,;]+/)
          .filter(Boolean),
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
  for (const [i, s] of settings.entries()) {
    if (outOfTime(deadline, 'przypomnienia o płatnościach (firmy)', settings.length - i)) break
    if (demo.has(s.company_id as string)) continue
    out.companies++
    try {
      await remindCompany(s)
    } catch (e) {
      out.failed++
      console.error('[przypomnienia] firma', s.company_id, (e as Error).message)
    }
  }
  return out
}

function addDays(iso: string, n: number) {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
