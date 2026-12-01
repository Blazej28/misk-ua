import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailConfigured, sendEmail, textToHtml } from '@/lib/email/send'
import { withCompany } from '@/lib/company-link'
import { monthLabelLower, shiftMonth } from '@/lib/months'
import { todayInPoland } from '@/lib/insurance/reminders'
import { OBLIGATION_LABEL, daysBetween, documentsReminderDue, reminderDue } from './core'
import { clientEmails } from './server'

/**
 * Przypomnienia panelu biura (codzienny cron /api/cron/daily). Oba działają tylko dla klientów,
 * którym biuro je włączyło (office_client_settings), więc bez ustawienia nic nie wychodzi.
 *  - runTaxReminders: X dni po terminie, gdy podatek lub składka wysłane klientowi są niezapłacone
 *    i klient nie potwierdził zapłaty; raz na pozycję (reminder_sent_at).
 *  - runDocumentsReminders: raz w miesiącu, w ciągu 3 dni przed wybranym dniem, prośba o dokumenty
 *    za poprzedni miesiąc, chyba że klient potwierdził już komplet.
 */

const pln = (n: number) => n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const plDate = (iso: string) => iso.split('-').reverse().join('.')
const baseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')

export async function runTaxReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const { data: settings, error } = await supabase.from('office_client_settings').select('company_id, tax_reminder_days').not('tax_reminder_days', 'is', null)
  if (error) throw new Error(error.message)
  const out = { companies: (settings ?? []).length, sent: 0, emailed: 0 }
  for (const s of settings ?? []) {
    if (deadline && Date.now() > deadline) break
    const { data: obs } = await supabase
      .from('tax_obligations')
      .select('id, month, tax_type, amount, paid_amount, due_date, status, sent_at, client_paid_at, reminder_sent_at, account_number')
      .eq('company_id', s.company_id)
      .not('sent_at', 'is', null)
      .is('reminder_sent_at', null)
      .is('client_paid_at', null)
      .neq('status', 'paid')
      .lte('due_date', today)
      .limit(200)
    const due = (obs ?? []).filter(o => reminderDue({ ...o, amount: Number(o.amount), paid_amount: Number(o.paid_amount || 0) }, today, s.tax_reminder_days))
    if (!due.length) continue
    const left = (o: (typeof due)[number]) => Math.round((Number(o.amount) - Number(o.paid_amount || 0)) * 100) / 100
    const total = due.reduce((sum, o) => sum + left(o), 0)
    const lines = due.map(o => `${OBLIGATION_LABEL[o.tax_type] ?? o.tax_type} za ${monthLabelLower(o.month)}: ${pln(left(o))} PLN, termin ${plDate(o.due_date!)} (${daysBetween(o.due_date!, today)} dni temu)${o.account_number ? `, rachunek ${o.account_number}` : ''}`)
    const title = `Przypomnienie: do zapłaty ${pln(total)} PLN po terminie`
    const body = `Nie widzimy jeszcze zapłaty: ${lines.join('; ')}. Jeśli już zapłaciłeś, kliknij „Zapłaciłem” przy pozycji na pulpicie.`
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
    await supabase.from('tax_obligations').update({ reminder_sent_at: new Date().toISOString() }).in('id', due.map(o => o.id))
    out.sent++
    if (emailConfigured()) {
      const to = await clientEmails(s.company_id, 'finance')
      if (to.length) {
        const r = await sendEmail({ to, subject: title, text: body, html: textToHtml(body, { label: 'Zobacz kwoty do zapłaty', url: withCompany(`${baseUrl()}/client`, s.company_id) }) })
        if ('error' in r) console.error('[office-tax-reminders] email failed:', r.error)
        else out.emailed++
      }
    }
  }
  return out
}

export async function runDocumentsReminders(deadline?: number, today = todayInPoland()) {
  const supabase = createServiceRoleClient()
  const { data: settings, error } = await supabase
    .from('office_client_settings')
    .select('company_id, documents_reminder_day, documents_reminder_sent_month')
    .not('documents_reminder_day', 'is', null)
  if (error) throw new Error(error.message)
  const thisMonth = today.slice(0, 7)
  const period = shiftMonth(thisMonth, -1)
  const ids = (settings ?? []).map(s => s.company_id)
  const { data: lists } = ids.length
    ? await supabase.from('monthly_checklists').select('company_id, client_confirmed_complete').in('company_id', ids).eq('month', period)
    : { data: [] }
  const confirmed = new Set((lists ?? []).filter(l => l.client_confirmed_complete).map(l => l.company_id))
  const out = { companies: ids.length, sent: 0, emailed: 0 }
  for (const s of settings ?? []) {
    if (deadline && Date.now() > deadline) break
    if (!documentsReminderDue({ day: s.documents_reminder_day, sentMonth: s.documents_reminder_sent_month, today, confirmed: confirmed.has(s.company_id) })) continue
    const dueDay = `${String(s.documents_reminder_day).padStart(2, '0')}.${thisMonth.slice(5, 7)}.${thisMonth.slice(0, 4)}`
    const title = `Dokumenty za ${monthLabelLower(period)} prześlij do ${dueDay}`
    const body = `Przypominamy o dokumentach za ${monthLabelLower(period)}: faktury kosztowe, wyciągi, umowy i inne dowody. Prześlij je do ${dueDay}, a na koniec kliknij „Potwierdzam komplet dokumentów” na pulpicie.`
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
    await supabase.from('office_client_settings').update({ documents_reminder_sent_month: thisMonth }).eq('company_id', s.company_id)
    out.sent++
    if (emailConfigured()) {
      const to = await clientEmails(s.company_id, 'documents')
      if (to.length) {
        const r = await sendEmail({ to, subject: title, text: body, html: textToHtml(body, { label: 'Przejdź do pulpitu', url: withCompany(`${baseUrl()}/client`, s.company_id) }) })
        if ('error' in r) console.error('[office-docs-reminders] email failed:', r.error)
        else out.emailed++
      }
    }
  }
  return out
}
