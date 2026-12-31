import { APP_TIME_ZONE } from '@/lib/country'
import { zusBenefitsByList } from '@/lib/hr/payroll-cost'
import { payrollGlLines, type PayrollViewTotals } from '@/lib/hr/payroll-view'
import { allRows } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { txRpc } from '@/lib/supabase/tx-rpc'
import { round2 } from '@/lib/utils'
import type { GlEntryInput, GlLineInput } from './auto'
import { glClient } from './db'
import { periodClosedError } from './periods-server'
import { entryRow, ensureYearOpen, insertEntry, lineRows } from './store'
import { stornoEntry } from './storno'

/**
 * Zaksięgowanie listy płac w dzienniku (audyt 360, SEC-16). Lista cofnięta, przeliczona i księgowana ponownie nie może
 * zostać w księgach ze starymi kwotami:
 *  - dowód z tymi samymi kwotami zostaje bez zmian,
 *  - dowód w buforze jest zastępowany nowym,
 *  - dowód zaksięgowany dostaje storno i nowy dowód (oba w buforze), klucz źródła pay:<id>:2, :3…
 *    Klucz pay:<id> zostaje przy pierwszym dowodzie, więc „Generuj propozycje” nadal nie dubluje listy.
 */

type List = { id: string; name: string; period_end: string; totals: PayrollViewTotals }
type Entry = {
  id: string
  status: string
  source_key: string
  booking_date: string
  doc_date: string
  doc_number: string
  journal: string
  entry_no: number | null
  description: string
  counterparty_nip: string | null
  counterparty_name: string | null
}

export type PayrollBooking =
  { error: string } | { entryId: string; change: 'new' | 'same' | 'replaced' | 'reversed'; date: string }

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: APP_TIME_ZONE }).format(new Date())

const closedError = async (companyId: string, date: string) =>
  (await ensureYearOpen(companyId, Number(date.slice(0, 4)))) ?? (await periodClosedError(companyId, date))

const sum = (lines: GlLineInput[], account: string, side: 'Wn' | 'Ma') =>
  round2(
    lines
      .filter(l => l.side === side && String(l.account_number).startsWith(account))
      .reduce((s, l) => s + Number(l.amount), 0),
  )

/** Kwoty na rozrachunkach: konto kosztów księgowa mogła zmienić (np. na zespół 5), to nie jest różnica w liście. */
const settlements = (lines: GlLineInput[]) =>
  [
    sum(lines, '231', 'Ma'),
    sum(lines, '231', 'Wn'),
    sum(lines, '225', 'Ma'),
    sum(lines, '229', 'Ma'),
    sum(lines, '229', 'Wn'),
    sum(lines, '234', 'Ma'),
  ].join('|')

/** Dowód z „Generuj propozycje”: tylko brutto i składki pracodawcy, bez potrąceń (te księgowa dekretuje osobno). */
async function shortLines(list: List): Promise<GlLineInput[]> {
  const { gross, zusEmployer } = list.totals
  const benefits = Math.min(gross, (await zusBenefitsByList([list.id])).get(list.id) ?? 0)
  const lines: GlLineInput[] = [
    { account_number: '404', side: 'Wn', amount: round2(gross - benefits) },
    { account_number: '229', side: 'Wn', amount: benefits },
    { account_number: '231', side: 'Ma', amount: gross, settlement_doc: list.name },
    { account_number: '405', side: 'Wn', amount: zusEmployer },
    { account_number: '229', side: 'Ma', amount: zusEmployer },
  ]
  return lines.filter(l => round2(l.amount) !== 0)
}

export async function bookPayrollList(companyId: string, list: List, userId: string): Promise<PayrollBooking> {
  const supabase = createServiceRoleClient()
  const key = `pay:${list.id}`
  const { data, error } = await allRows(
    supabase.from('gl_entries').select('*').eq('company_id', companyId).like('source_key', `${key}%`),
  )
  if (error) throw new Error(error.message)
  const entries = data as unknown as Entry[]

  // Dowód ze stornem jest już wycofany z ksiąg
  const reversed = new Set<string>()
  if (entries.length) {
    const { data: rev, error: re } = await allRows(
      supabase
        .from('gl_entries')
        .select('id, reversal_of')
        .eq('company_id', companyId)
        .in(
          'reversal_of',
          entries.map(e => e.id),
        ),
    )
    if (re) throw new Error(re.message)
    for (const r of rev) reversed.add(String(r.reversal_of))
  }
  const active = entries.filter(e => !reversed.has(e.id))
  const old = active[0] ?? null
  if (active.length > 1)
    return {
      error: 'Ta lista płac ma w dzienniku więcej niż jeden dowód. Zostaw jeden, pozostałe usuń albo wystornuj.',
    }

  let oldLines: GlLineInput[] = []
  if (old) {
    const { data: l, error: le } = await allRows(supabase.from('gl_lines').select('*').eq('entry_id', old.id))
    if (le) throw new Error(le.message)
    oldLines = l.map(x => ({ ...x, amount: Number(x.amount) })) as unknown as GlLineInput[]
  }
  const short = !!old && sum(oldLines, '231', 'Wn') === 0
  const lines = short ? await shortLines(list) : payrollGlLines(list.totals, list.name)
  if (old && settlements(oldLines) === settlements(lines))
    return { entryId: old.id, change: 'same', date: old.booking_date }

  // Poprawka zaksięgowanej listy z zamkniętego miesiąca trafia pod dzisiejszą datę (w tym samym roku)
  let date = list.period_end
  let closed = await closedError(companyId, date)
  const now = today()
  if (closed && old?.status === 'posted' && now > date && now.slice(0, 4) === date.slice(0, 4)) {
    date = now
    closed = await closedError(companyId, date)
  }
  if (closed) return { error: closed }
  if (old && old.status === 'posted' && date < old.booking_date) date = old.booking_date

  const last = entries.reduce((m, e) => Math.max(m, Number(e.source_key.slice(key.length + 1)) || 1), 0)
  const entry: GlEntryInput = {
    journal: 'PLA',
    doc_number: list.name || `LP ${list.period_end}`,
    doc_date: list.period_end,
    booking_date: date,
    description: old
      ? 'Lista płac od kadr po zmianie: wynagrodzenia, potrącenia i składki pracodawcy'
      : 'Lista płac od kadr: wynagrodzenia, potrącenia i składki pracodawcy',
    source_key: old?.status === 'buffer' ? old.source_key : last ? `${key}:${last + 1}` : key,
    lines,
  }

  const change = !old ? 'new' : old.status === 'buffer' ? 'replaced' : 'reversed'
  const storno =
    change === 'reversed'
      ? stornoEntry({ ...old!, lines: oldLines }, { kind: 'red', bookingDate: date, reason: 'zmieniona lista płac' })
      : null
  // Nowy dowód w miejsce starego (albo storno i nowy dowód) w jednej transakcji: błąd nie zostawia dziury w księgach
  const saved = await txRpc<string>(
    'misk_gl_replace_entry',
    {
      p_company: companyId,
      p_replace: change === 'replaced' ? old!.id : null,
      p_entries: [...(storno ? [storno] : []), entry].map(e => ({
        entry: entryRow(companyId, e, userId),
        lines: lineRows(e),
      })),
    },
    glClient(userId, 'payroll_book'),
  )
  if (saved.error) return { error: saved.error.message }
  if (!saved.missing) return { entryId: saved.data, change, date }

  // Baza bez migracji 540: najpierw zapis nowego dowodu, dopiero potem usunięcie starego
  let stornoId: string | null = null
  if (storno) {
    const s = await insertEntry(companyId, storno, userId, 'payroll_book')
    if ('error' in s && s.error) return { error: s.error.message }
    stornoId = (s as { id: string }).id
  }
  const source_key = change === 'replaced' ? `${key}:${last + 1}` : entry.source_key
  const r = await insertEntry(companyId, { ...entry, source_key }, userId, 'payroll_book')
  if ('error' in r && r.error) {
    // Samo storno bez nowego dowodu zaniżyłoby koszty płac
    if (stornoId) await supabase.from('gl_entries').delete().eq('id', stornoId).eq('company_id', companyId)
    return { error: r.error.message }
  }
  const entryId = (r as { id: string }).id
  if (change === 'replaced') {
    const { data: gone, error: de } = await supabase
      .from('gl_entries')
      .delete()
      .eq('id', old!.id)
      .eq('company_id', companyId)
      .eq('status', 'buffer')
      .select('id')
    if (de || !gone?.length) {
      // Stary dowód został (błąd albo właśnie go zaksięgowano): dwa dowody podwoiłyby koszty płac
      await supabase.from('gl_entries').delete().eq('id', entryId).eq('company_id', companyId)
      return {
        error:
          de?.message ?? 'Ten dowód właśnie się zmienił albo został zaksięgowany – odśwież stronę i spróbuj ponownie',
      }
    }
    await supabase
      .from('gl_entries')
      .update({ source_key: old!.source_key })
      .eq('id', entryId)
      .eq('company_id', companyId)
  }
  return { entryId, change, date }
}
