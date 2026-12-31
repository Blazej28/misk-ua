import { outOfTime } from '@/lib/cron/partial'
import { fetchAllByKey } from '@/lib/supabase/fetch-all'
import { APP_LOCALE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { projectInvoices, projectTotals, type Project } from './projects'
import { companiesWithModuleDisabled } from '@/lib/modules/server'

/** Ile dni przed terminem zwrotu kaucji wysyłamy przypomnienie. */
export const RETENTION_REMINDER_DAYS_BEFORE = 30

/**
 * Dla projektów, którym zbliża się termin zwrotu kaucji gwarancyjnej
 * (data zakończenia + X lat + Y miesięcy), tworzy powiadomienie w aplikacji. Raz na projekt.
 * Wołane z codziennego crona.
 */
export async function runRetentionReminders(deadline?: number) {
  const supabase = createServiceRoleClient()
  const limit = new Date(Date.now() + RETENTION_REMINDER_DAYS_BEFORE * 86400000).toISOString().slice(0, 10)
  // Wszystkie: projekty firm z wyłączonym modułem nie dostają znacznika, więc przy limicie blokowały kolejkę na stałe
  const data = await fetchAllByKey((after, size) => {
    const q = supabase
      .from('projects')
      .select('*')
      .is('reminder_sent_at', null)
      .neq('status', 'settled')
      .not('retention_due_date', 'is', null)
      .lte('retention_due_date', limit)
      .order('id')
      .limit(size)
    return after ? q.gt('id', after) : q
  }, 'id')
  // Firmy z wyłączonym modułem kaucji pomijamy bez oznaczania „wysłano”, więc po włączeniu przypomnienie przyjdzie.
  const all = data as unknown as Project[]
  const off = await companiesWithModuleDisabled([...new Set(all.map(p => p.company_id))], 'retention')
  const projects = all.filter(p => !off.has(p.company_id))
  const invoices = await projectInvoices(projects.map(p => p.id))
  let sent = 0
  for (const [i, p] of projects.entries()) {
    if (outOfTime(deadline, 'kaucje', projects.length - i)) break
    const t = projectTotals(invoices.filter(i => i.project_id === p.id))
    const amount = t.retentionHeld.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: p.company_id,
      title: `Kaucja do odebrania: ${p.name}`,
      body:
        `Termin zwrotu kaucji gwarancyjnej za projekt „${p.name}”${p.buyer_name ? ` (${p.buyer_name})` : ''} mija ${p.retention_due_date}. ` +
        (t.retentionHeld > 0 ? `Zatrzymana kwota: ${amount} грн. ` : '') +
        `Wystąp do zamawiającego o wypłatę.`,
      type: 'retention_reminder',
      status: 'unread',
      metadata: {
        project_id: p.id,
        retention_due_date: p.retention_due_date,
        retention_held: t.retentionHeld,
        link: `/invoices/projects/${p.id}`,
      },
    })
    if (insErr) continue
    await supabase.from('projects').update({ reminder_sent_at: new Date().toISOString() }).eq('id', p.id)
    sent++
  }
  const short = await runShortRetentionReminders(deadline)
  return { checked: projects.length + short.checked, sent: sent + short.sent }
}

/**
 * Kaucja krótkoterminowa (należyte wykonanie) z umowy: przypomnienie przed terminem zwrotu
 * liczonym od zakończenia projektu. Raz na umowę.
 */
async function runShortRetentionReminders(deadline?: number) {
  const supabase = createServiceRoleClient()
  const limit = new Date(Date.now() + RETENTION_REMINDER_DAYS_BEFORE * 86400000).toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('project_contracts')
    .select(
      'id, company_id, project_id, retention_short_due_date, retention_short_percent, projects(name, buyer_name, status)',
    )
    .eq('status', 'confirmed')
    .is('short_reminder_sent_at', null)
    .not('retention_short_due_date', 'is', null)
    .lte('retention_short_due_date', limit)
    .limit(200)
  // Brak tabeli (migracja 027 nieuruchomiona) nie może zatrzymać pozostałych przypomnień
  if (error) return { checked: 0, sent: 0 }
  let sent = 0
  const off = await companiesWithModuleDisabled(
    [...new Set((data ?? []).map(c => c.company_id as string))],
    'retention',
  )
  for (const c of (data ?? []).filter(c => !off.has(c.company_id as string))) {
    if (deadline && Date.now() > deadline) break
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (Array.isArray(c.projects) ? c.projects[0] : c.projects) as any
    if (!p || p.status === 'settled') continue
    const { data: rows } = await supabase
      .from('invoice_deductions')
      .select('amount')
      .eq('contract_id', c.id)
      .eq('kind', 'retention_short')
    const held = (rows ?? []).reduce((s, r) => s + Number(r.amount), 0)
    const amount = held.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const { error: insErr } = await supabase.from('client_notifications').insert({
      company_id: c.company_id,
      title: `Kaucja za należyte wykonanie do odebrania: ${p.name}`,
      body:
        `Termin zwrotu kaucji krótkoterminowej (należyte wykonanie) za projekt „${p.name}”${p.buyer_name ? ` (${p.buyer_name})` : ''} mija ${c.retention_short_due_date}. ` +
        (held > 0 ? `Zatrzymana kwota wg rozpisanych faktur: ${amount} грн. ` : '') +
        `Wystąp do zamawiającego o wypłatę.`,
      type: 'retention_reminder',
      status: 'unread',
      metadata: {
        project_id: c.project_id,
        contract_id: c.id,
        retention_due_date: c.retention_short_due_date,
        retention_held: held,
        link: `/invoices/projects/${c.project_id}`,
      },
    })
    if (insErr) continue
    await supabase.from('project_contracts').update({ short_reminder_sent_at: new Date().toISOString() }).eq('id', c.id)
    sent++
  }
  return { checked: (data ?? []).length, sent }
}
