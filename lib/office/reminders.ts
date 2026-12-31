import { outOfTime } from '@/lib/cron/partial'
import { chunks, fetchAllByKey } from '@/lib/supabase/fetch-all'
import { APP_LOCALE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { logMailError } from '@/lib/email/log'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { withCompany } from '@/lib/company-link'
import { monthLabelLower, shiftMonth } from '@/lib/months'
import { todayInPoland } from '@/lib/insurance/reminders'
import { OBLIGATION_LABEL, daysBetween, documentsReminderDue, reminderDue } from './core'
import { clientEmails } from './server'
import { resolveAllSettledTaxNotices } from '@/lib/tax/payments'
import { withEffectiveDue } from '@/lib/tax/due-dates'

/**
 * Przypomnienia panelu biura (codzienny cron /api/cron/daily). Oba działają tylko dla klientów,
 * którym biuro je włączyło (office_client_settings), więc bez ustawienia nic nie wychodzi.
 *  - runTaxReminders: X dni po terminie, gdy podatek lub składka wysłane klientowi są niezapłacone
 *    i klient nie potwierdził zapłaty; raz na pozycję (reminder_sent_at).
 *  - runDocumentsReminders: raz w miesiącu, w ciągu 3 dni przed wybranym dniem, prośba o dokumenty
 *    za poprzedni miesiąc, chyba że klient potwierdził już komplet.
 */

const pln = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const plDate = (iso: string) => iso.split('-').reverse().join('.')
const baseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')

export async function runTaxReminders(deadline?: number, today = todayInPoland()) {
  await resolveAllSettledTaxNotices(deadline).catch(e =>
    console.error('[office-tax-reminders] resolve failed:', (e as Error).message),
  )
  const supabase = createServiceRoleClient()
  const settings = await fetchAllByKey<{ id: string; company_id: string; tax_reminder_days: number }>((after, size) => {
    const q = supabase
      .from('office_client_settings')
      .select('id, company_id, tax_reminder_days')
      .not('tax_reminder_days', 'is', null)
      .order('id')
      .limit(size)
    return after ? q.gt('id', after) : q
  }, 'id')
  const out = { companies: settings.length, sent: 0, emailed: 0 }
  for (const [i, s] of settings.entries()) {
    if (outOfTime(deadline, 'przypomnienia o podatkach (firmy)', settings.length - i)) break
    const { data: obs } = await supabase
      .from('tax_obligations')
      .select(
        'id, month, tax_type, amount, paid_amount, due_date, status, sent_at, client_paid_at, reminder_sent_at, account_number',
      )
      .eq('company_id', s.company_id)
      .not('sent_at', 'is', null)
      .is('reminder_sent_at', null)
      .is('client_paid_at', null)
      .neq('status', 'paid')
      .lte('due_date', today)
      .limit(200)
    const due = withEffectiveDue(obs).filter(o =>
      reminderDue(
        { ...o, amount: Number(o.amount), paid_amount: Number(o.paid_amount || 0) },
        today,
        s.tax_reminder_days,
      ),
    )
    if (!due.length) continue
    const left = (o: (typeof due)[number]) => Math.round((Number(o.amount) - Number(o.paid_amount || 0)) * 100) / 100
    const total = due.reduce((sum, o) => sum + left(o), 0)
    const lines = due.map(
      o =>
        `${OBLIGATION_LABEL[o.tax_type] ?? o.tax_type} за ${monthLabelLower(o.month)}: ${pln(left(o))} грн, строк ${plDate(o.due_date!)} (${daysBetween(o.due_date!, today)} дн. тому)${o.account_number ? `, рахунок ${o.account_number}` : ''}`,
    )
    const title = `Нагадування: прострочено до сплати ${pln(total)} грн`
    const body = `Ми ще не бачимо оплати: ${lines.join('; ')}. Якщо ви вже сплатили, натисніть «Сплачено» біля позиції на панелі.`
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: s.company_id,
      title,
      body,
      type: 'tax_due',
      status: 'unread',
      metadata: { kind: 'tax_reminder', obligation_ids: due.map(o => o.id), total, link: '/client' },
    })
    if (insErr) {
      console.error('[office-tax-reminders] insert failed:', insErr.message)
      continue
    }
    await supabase
      .from('tax_obligations')
      .update({ reminder_sent_at: new Date().toISOString() })
      .in(
        'id',
        due.map(o => o.id),
      )
    out.sent++
    if (emailConfigured()) {
      const to = await clientEmails(s.company_id, 'finance')
      if (to.length) {
        const r = await sendEmail({
          to,
          subject: title,
          text: body,
          html: notificationEmailHtml(title, body, {
            label: 'Переглянути суми до сплати',
            url: withCompany(`${baseUrl()}/client`, s.company_id),
          }),
        })
        if ('error' in r) logMailError('[office-tax-reminders] email failed:', r.error)
        else out.emailed++
      }
    }
  }
  return out
}

export async function runDocumentsReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const settings = await fetchAllByKey<{
    id: string
    company_id: string
    documents_reminder_day: number
    documents_reminder_sent_month: string | null
  }>((after, size) => {
    const q = supabase
      .from('office_client_settings')
      .select('id, company_id, documents_reminder_day, documents_reminder_sent_month')
      .not('documents_reminder_day', 'is', null)
      .order('id')
      .limit(size)
    return after ? q.gt('id', after) : q
  }, 'id')
  const thisMonth = today.slice(0, 7)
  const period = shiftMonth(thisMonth, -1)
  const ids = settings.map(s => s.company_id)
  // Klient dwóch biur: jedna prośba w miesiącu, nawet gdy oba ustawiły przypomnienie
  const sentThisMonth = new Set(
    settings.filter(s => s.documents_reminder_sent_month === thisMonth).map(s => s.company_id),
  )
  const confirmed = new Set<string>()
  for (const part of chunks(ids)) {
    const { data: lists, error } = await supabase
      .from('monthly_checklists')
      .select('company_id')
      .in('company_id', part)
      .eq('month', period)
      .eq('client_confirmed_complete', true)
    // Bez tej listy przypomnienie poszłoby też do klientów, którzy potwierdzili komplet
    if (error) throw new Error(error.message)
    for (const l of lists ?? []) confirmed.add(String(l.company_id))
  }
  const out = { companies: ids.length, sent: 0, emailed: 0 }
  for (const [i, s] of settings.entries()) {
    if (outOfTime(deadline, 'przypomnienia o dokumentach (firmy)', settings.length - i)) break
    if (
      !documentsReminderDue({
        day: s.documents_reminder_day,
        sentMonth: sentThisMonth.has(s.company_id) ? thisMonth : s.documents_reminder_sent_month,
        today,
        confirmed: confirmed.has(s.company_id),
      })
    )
      continue
    const dueDay = `${String(s.documents_reminder_day).padStart(2, '0')}.${thisMonth.slice(5, 7)}.${thisMonth.slice(0, 4)}`
    const title = `Надішліть документи за ${monthLabelLower(period)} до ${dueDay}`
    const body = `Нагадуємо про документи за ${monthLabelLower(period)}: рахунки постачальників, виписки, договори та інші документи. Надішліть їх до ${dueDay}, а потім натисніть «Підтверджую, що документи всі» на панелі.`
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: s.company_id,
      title,
      body,
      type: 'missing_documents',
      status: 'unread',
      metadata: { kind: 'documents_reminder', month: period, link: '/client' },
    })
    if (insErr) {
      console.error('[office-docs-reminders] insert failed:', insErr.message)
      continue
    }
    await supabase
      .from('office_client_settings')
      .update({ documents_reminder_sent_month: thisMonth })
      .eq('company_id', s.company_id)
    sentThisMonth.add(s.company_id)
    out.sent++
    if (emailConfigured()) {
      const to = await clientEmails(s.company_id, 'documents')
      if (to.length) {
        const r = await sendEmail({
          to,
          subject: title,
          text: body,
          html: notificationEmailHtml(title, body, {
            label: 'Перейти до панелі',
            url: withCompany(`${baseUrl()}/client`, s.company_id),
          }),
        })
        if ('error' in r) logMailError('[office-docs-reminders] email failed:', r.error)
        else out.emailed++
      }
    }
  }
  return out
}
