import { APP_TIME_ZONE } from '@/lib/country'
import { distinctValues, rowsIn } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { AL_T } from './texts'
import { recalcPayments, type InvoiceRef } from '@/lib/invoicing/payments'
import { recomputeObligations } from '@/lib/tax/payments'
import { areaTables, groupEntries, historyCsv, UNDO_LIMIT, type ActivityEntry, type ActivityRow } from './core'

const COLS =
  'id, company_id, actor, op_id, table_name, row_key, parent_key, action, record_label, page, old_data, new_data, undoable, undo_block, undone_at, undone_by, created_at'

/** Brak tabeli (baza bez migracji 289) – historia po prostu pusta. */
const missingTable = (msg: string | undefined) =>
  !!msg && /company_activity_log|misk_undo_ops|schema cache|does not exist/i.test(msg)

/** Ostatnie operacje osoby w firmie (do przycisku „Cofnij”), najnowsze pierwsze. */
export async function myRecentEntries(companyId: string, userId: string): Promise<ActivityEntry[]> {
  const db = createServiceRoleClient()
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data, error } = await db
    .from('company_activity_log')
    .select(COLS)
    .eq('company_id', companyId)
    .eq('actor', userId)
    .is('undone_at', null)
    .gte('created_at', since)
    .order('id', { ascending: false })
    .limit(800)
  if (error) {
    if (missingTable(error.message)) return []
    throw new Error(error.message)
  }
  return groupEntries((data ?? []) as ActivityRow[]).slice(0, UNDO_LIMIT)
}

/**
 * Faktury, których wpłaty zmienia cofnięcie / przywrócenie operacji: po cofnięciu wpłaty status
 * „zapłacona” i kwota zapłacona faktury muszą zostać przeliczone tak samo jak po zwykłym usunięciu wpłaty.
 */
async function paymentTargets(companyId: string, ops: string[]): Promise<InvoiceRef[]> {
  if (!ops.length) return []
  const { data } = await createServiceRoleClient()
    .from('company_activity_log')
    .select('old_data, new_data')
    .eq('company_id', companyId)
    .eq('table_name', 'sales_invoice_payments')
    .in('op_id', ops)
  const out = new Map<string, InvoiceRef>()
  for (const r of data ?? []) {
    for (const d of [r.old_data, r.new_data] as (Record<string, unknown> | null)[]) {
      if (!d) continue
      const ref: InvoiceRef | null = d.invoice_id
        ? { source: 'app', id: String(d.invoice_id) }
        : d.ksef_invoice_id
          ? { source: 'ksef', id: String(d.ksef_invoice_id) }
          : d.archived_invoice_id
            ? { source: 'archive', id: String(d.archived_invoice_id) }
            : null
      if (ref) out.set(`${ref.source}:${ref.id}`, ref)
    }
  }
  return [...out.values()]
}

/**
 * Podatki i składki, których zapłaty zmienia cofnięcie / przywrócenie: status i kwota zapłacona liczą się
 * z wierszy zapłat. Operacje sprzed migracji 525 nie mają zapłaty w dzienniku – wtedy bierzemy zobowiązanie,
 * do którego nadal jest przypisany przelew.
 */
async function obligationTargets(companyId: string, ops: string[]): Promise<string[]> {
  if (!ops.length) return []
  const db = createServiceRoleClient()
  const { data } = await db
    .from('company_activity_log')
    .select('table_name, row_key, old_data, new_data')
    .eq('company_id', companyId)
    .in('table_name', ['tax_obligation_payments', 'tax_obligations'])
    .in('op_id', ops)
  const ids = new Set<string>()
  const obligations: string[] = []
  for (const r of data ?? []) {
    if (r.table_name === 'tax_obligations') obligations.push(String(r.row_key))
    else
      for (const d of [r.old_data, r.new_data] as (Record<string, unknown> | null)[])
        if (d?.obligation_id) ids.add(String(d.obligation_id))
  }
  if (obligations.length) {
    const { data: paid } = await rowsIn(obligations, part =>
      db.from('tax_obligation_payments').select('obligation_id').eq('company_id', companyId).in('obligation_id', part),
    )
    for (const p of paid ?? []) ids.add(String(p.obligation_id))
  }
  return [...ids]
}

async function recalcTargets(refs: InvoiceRef[], obligations: string[]) {
  if (obligations.length)
    await recomputeObligations(obligations).catch(e =>
      console.error('[historia] przeliczenie zapłat podatków:', (e as Error).message),
    )
  for (const ref of refs)
    await recalcPayments(ref).catch(e => console.error('[historia] przeliczenie wpłat faktury:', (e as Error).message))
}

export async function undoOps(companyId: string, userId: string, ops: string[]): Promise<number> {
  const db = createServiceRoleClient()
  const targets = await paymentTargets(companyId, ops)
  const obligations = await obligationTargets(companyId, ops)
  const { data, error } = await db.rpc('misk_undo_ops', { p_ops: ops, p_actor: userId, p_company: companyId })
  if (error) throw new Error(missingTable(error.message) ? AL_T.notEnabled : error.message)
  await recalcTargets(targets, obligations)
  return Number(data ?? 0)
}

export interface HistoryFilter {
  actor?: string | null
  q?: string | null
  beforeId?: number | null
  /** INSERT / UPDATE / DELETE */
  action?: string | null
  /** Obszar z filtra „Gdzie” (AL_AREAS.id) */
  area?: string | null
  /** Tabele, których osoba nie może oglądać (np. Administrator bez „Rachunki bankowe” – audyt H-10) */
  hiddenTables?: string[]
  /** RRRR-MM-DD (włącznie), czas polski */
  from?: string | null
  to?: string | null
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Początek dnia w Polsce (CET/CEST) jako ISO – wystarczy przybliżenie przez przesunięcie strefy z Intl. */
function warsawDayStart(day: string): string {
  const utc = new Date(`${day}T00:00:00Z`)
  const off = new Intl.DateTimeFormat('en-US', { timeZone: APP_TIME_ZONE, timeZoneName: 'shortOffset' })
    .formatToParts(utc)
    .find(p => p.type === 'timeZoneName')?.value
  const h = Number(/GMT([+-]\d+)/.exec(off ?? '')?.[1] ?? 1)
  return new Date(utc.getTime() - h * 3_600_000).toISOString()
}

function historyQuery(companyId: string, f: HistoryFilter, limit: number) {
  const db = createServiceRoleClient()
  let q = db
    .from('company_activity_log')
    .select(COLS)
    .eq('company_id', companyId)
    .order('id', { ascending: false })
    .limit(limit)
  if (f.actor) q = q.eq('actor', f.actor)
  if (f.beforeId) q = q.lt('id', f.beforeId)
  if (f.q) q = q.ilike('record_label', `%${f.q.replace(/[%_,()]/g, ' ').trim()}%`)
  if (f.action && ['INSERT', 'UPDATE', 'DELETE'].includes(f.action)) q = q.eq('action', f.action)
  const tables = areaTables(f.area)
  if (tables.length) q = q.in('table_name', tables)
  const hidden = (f.hiddenTables ?? []).filter(t => /^[a-z_]+$/.test(t))
  if (hidden.length) q = q.not('table_name', 'in', `(${hidden.join(',')})`)
  if (f.from && DAY.test(f.from)) q = q.gte('created_at', warsawDayStart(f.from))
  if (f.to && DAY.test(f.to)) {
    const next = new Date(Date.parse(`${f.to}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    q = q.lt('created_at', warsawDayStart(next))
  }
  return q
}

/** Historia firmy (wszyscy), strona po ~300 zmian. */
export async function companyHistory(companyId: string, f: HistoryFilter) {
  const db = createServiceRoleClient()
  const { data, error } = await historyQuery(companyId, f, 300)
  if (error) {
    if (missingTable(error.message))
      return { entries: [] as ActivityEntry[], nextBefore: null, people: [] as { id: string; name: string }[] }
    throw new Error(error.message)
  }
  const rows = (data ?? []) as ActivityRow[]
  const entries = groupEntries(rows, false)
  const actors = [...new Set(rows.flatMap(r => [r.actor, r.undone_by ?? '']).filter(Boolean))]
  // Wszystkie osoby, które coś robiły w firmie (do filtra), nie tylko z tej strony
  const who = await distinctValues(after => {
    const q = db.from('company_activity_log').select('actor').eq('company_id', companyId).order('actor').limit(1)
    return after === null ? q : q.gt('actor', after)
  }, 'actor')
  for (const id of who) if (!actors.includes(id)) actors.push(id)
  const names = await userNames(actors)
  return {
    entries,
    nextBefore: rows.length === 300 ? rows[rows.length - 1].id : null,
    people: actors.map(id => ({ id, name: names[id] ?? id })),
  }
}

/** Historia z filtrami jako CSV (do 10 000 zmian, najnowsze pierwsze). */
export async function companyHistoryCsv(companyId: string, f: HistoryFilter, fmtDate: (iso: string) => string) {
  const rows: ActivityRow[] = []
  let before = f.beforeId ?? null
  for (let i = 0; i < 10; i++) {
    const { data, error } = await historyQuery(companyId, { ...f, beforeId: before }, 1000)
    if (error) {
      if (missingTable(error.message)) break
      throw new Error(error.message)
    }
    const page = (data ?? []) as ActivityRow[]
    rows.push(...page)
    if (page.length < 1000) break
    before = page[page.length - 1].id
  }
  const names = await userNames([...new Set(rows.flatMap(r => [r.actor, r.undone_by ?? '']).filter(Boolean))])
  return historyCsv(rows, names, fmtDate)
}

/** „Przywróć” w historii: właściciel wycofuje zmianę dowolnej osoby (uprawnienia sprawdza trasa). */
export async function restoreOps(companyId: string, by: string, ops: string[]): Promise<number> {
  const db = createServiceRoleClient()
  const targets = await paymentTargets(companyId, ops)
  const obligations = await obligationTargets(companyId, ops)
  const { data, error } = await db.rpc('misk_restore_ops', { p_ops: ops, p_by: by, p_company: companyId })
  if (error)
    throw new Error(
      missingTable(error.message) || /misk_restore_ops/.test(error.message) ? AL_T.notEnabled : error.message,
    )
  await recalcTargets(targets, obligations)
  return Number(data ?? 0)
}

export async function userNames(ids: string[]): Promise<Record<string, string>> {
  const clean = ids.filter(id => id && !id.startsWith('system'))
  if (!clean.length) return {}
  const { data } = await createServiceRoleClient().from('users').select('id, name, email').in('id', clean.slice(0, 500))
  const out: Record<string, string> = {}
  for (const u of data ?? []) out[String(u.id)] = String(u.name || u.email || u.id)
  return out
}

/**
 * Czyszczenie historii sprzed daty (tylko właściciel; sprawdza trasa) i wpis, kto wyczyścił – w jednej transakcji
 * funkcją bazy (migracja 374): inaczej wpisów historii nie da się usunąć ani zmienić.
 */
export async function clearHistory(
  companyId: string,
  before: string,
  trace: { actor: string; label: string },
): Promise<number> {
  const db = createServiceRoleClient()
  const rpc = await db.rpc('misk_clear_activity_history', {
    p_company: companyId,
    p_before: before,
    p_actor: trace.actor,
    p_label: trace.label,
  })
  if (!rpc.error) return Number(rpc.data ?? 0)
  if (!/misk_clear_activity_history|schema cache|PGRST202|42883/.test(`${rpc.error.code} ${rpc.error.message}`))
    throw new Error(rpc.error.message)
  // Baza bez migracji 374: po staremu
  const { data, error } = await db
    .from('company_activity_log')
    .delete()
    .eq('company_id', companyId)
    .lt('created_at', before)
    .select('id')
  if (error) throw new Error(error.message)
  await db.from('company_activity_log').insert({
    company_id: companyId,
    actor: trace.actor,
    op_id: `clear:${Date.now()}`,
    table_name: 'company_activity_log',
    action: 'DELETE',
    record_label: trace.label,
    undoable: false,
    undo_block: trace.label,
  })
  return data?.length ?? 0
}
