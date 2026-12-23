import { createServiceRoleClient } from '@/lib/supabase/server'
import { round2 } from '@/lib/jpk/fa-summary'
import { computeMonthState, type MonthItem, type MonthTotals } from './state'
import { taxDelta } from './tax'

/**
 * Zamknięcie miesiąca i wykrywanie zmian po zamknięciu.
 * Przy zamknięciu zapisujemy wynik (snapshot) i stan dokumentów (items). Potem każde sprawdzenie
 * liczy miesiąc od nowa i porównuje pozycje: nowa, zmieniona albo usunięta pozycja to zmiana,
 * która trafia do listy zmian i jako powiadomienie do księgowej, która zamknęła miesiąc.
 */

export interface ClosingRow {
  id: string
  company_id: string
  month: string
  status: 'closed' | 'reopened'
  closed_at: string
  closed_by: string | null
  reopened_at: string | null
  reopened_by: string | null
  snapshot: MonthTotals | Record<string, never>
  current_totals: MonthTotals | Record<string, never>
  items: Record<string, MonthItem>
  last_check_at: string | null
}

export const CHANGE_NOTIFICATION_TYPE = 'closed_month_change'

const fmt = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const monthLabel = (m: string) => `${m.slice(5, 7)}.${m.slice(0, 4)}`

export async function closeMonth(companyId: string, month: string, userId: string) {
  const supabase = createServiceRoleClient()
  const state = await computeMonthState(companyId, month)
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('month_closings')
    .upsert(
      {
        company_id: companyId,
        month,
        status: 'closed',
        closed_at: now,
        closed_by: userId,
        reopened_at: null,
        reopened_by: null,
        snapshot: state.totals,
        current_totals: state.totals,
        items: state.items,
        last_check_at: now,
        updated_at: now,
      },
      { onConflict: 'company_id,month' },
    )
    .select()
    .single()
  if (error) throw new Error(error.message)
  // Stare, nieprzyjęte zmiany z poprzedniego zamknięcia są już ujęte w nowym wyniku
  await supabase
    .from('month_closing_changes')
    .update({ acknowledged_at: now, acknowledged_by: userId })
    .eq('closing_id', data.id)
    .is('acknowledged_at', null)
  await resolveNotifications(companyId, month)
  return { closing: data as ClosingRow, state }
}

export async function reopenMonth(companyId: string, month: string, userId: string) {
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('month_closings')
    .update({ status: 'reopened', reopened_at: now, reopened_by: userId, updated_at: now })
    .eq('company_id', companyId)
    .eq('month', month)
    .select()
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as ClosingRow | null
}

async function resolveNotifications(companyId: string, month: string) {
  const supabase = createServiceRoleClient()
  await supabase
    .from('client_notifications')
    .update({ status: 'resolved' })
    .eq('company_id', companyId)
    .eq('type', CHANGE_NOTIFICATION_TYPE)
    .eq('status', 'unread')
    .contains('metadata', { month })
}

/** Porównuje stan pozycji z zapisanym; zwraca zmiany z wpływem na VAT i dochód. */
export function diffItems(before: Record<string, MonthItem>, after: Record<string, MonthItem>) {
  const out: { key: string; kind: 'added' | 'changed' | 'removed'; item: MonthItem; vat: number; revenue: number; income: number }[] = []
  for (const [key, a] of Object.entries(after)) {
    const b = before[key]
    if (!b) {
      out.push({ key, kind: 'added', item: a, vat: a.vat, revenue: a.revenue, income: round2(a.revenue - a.cost) })
      continue
    }
    const vat = round2(a.vat - b.vat)
    const revenue = round2(a.revenue - b.revenue)
    const income = round2(a.revenue - a.cost - (b.revenue - b.cost))
    if (vat || revenue || income || !!a.unknown !== !!b.unknown) out.push({ key, kind: 'changed', item: a, vat, revenue, income })
  }
  for (const [key, b] of Object.entries(before)) {
    if (!after[key]) out.push({ key, kind: 'removed', item: b, vat: -b.vat, revenue: -b.revenue, income: round2(-(b.revenue - b.cost)) })
  }
  return out
}

const KIND_LABEL = { added: 'Nowy', changed: 'Zmieniony', removed: 'Usunięty' } as const

/** Sprawdza zamknięte miesiące (wszystkie albo jednej firmy) i zgłasza zmiany. */
export async function checkClosedMonths(opts: { companyId?: string; deadline?: number } = {}) {
  const supabase = createServiceRoleClient()
  let q = supabase.from('month_closings').select('*').eq('status', 'closed').order('last_check_at', { ascending: true, nullsFirst: true })
  if (opts.companyId) q = q.eq('company_id', opts.companyId)
  const { data: closings, error } = await q.limit(200)
  if (error) return { error: error.message }
  const result = { checked: 0, changes: 0 }
  for (const c of (closings ?? []) as ClosingRow[]) {
    if (opts.deadline && Date.now() > opts.deadline) break
    try {
      result.changes += await checkOne(c)
      result.checked++
    } catch (e) {
      console.error('[closing] check failed', c.company_id, c.month, (e as Error).message)
    }
  }
  return result
}

async function checkOne(c: ClosingRow): Promise<number> {
  const supabase = createServiceRoleClient()
  const state = await computeMonthState(c.company_id, c.month)
  const diffs = diffItems(c.items ?? {}, state.items)
  const now = new Date().toISOString()
  if (diffs.length) {
    const { data: company } = await supabase.from('companies').select('name').eq('id', c.company_id).maybeSingle()
    const rows = diffs.map(d => ({
      closing_id: c.id,
      company_id: c.company_id,
      month: c.month,
      item_key: d.key,
      source: d.item.source,
      kind: d.kind,
      label: `${KIND_LABEL[d.kind]}: ${d.item.label}${d.item.unknown ? ' (bez odczytanych kwot)' : ''}`,
      vat_delta: d.vat,
      income_delta: d.income,
      tax_delta: taxDelta(state.rule, d.revenue, d.income),
    }))
    const { error } = await supabase.from('month_closing_changes').insert(rows)
    if (error) throw new Error(error.message)
    const vat = round2(rows.reduce((s, r) => s + r.vat_delta, 0))
    const tax = round2(rows.reduce((s, r) => s + r.tax_delta, 0))
    const lines = rows.slice(0, 5).map(r => `• ${r.label}: VAT ${fmt(r.vat_delta)}, ${state.rule.label} ${fmt(r.tax_delta)}`)
    if (rows.length > 5) lines.push(`• i ${rows.length - 5} więcej`)
    await supabase.from('client_notifications').insert({
      company_id: c.company_id,
      assigned_to: c.closed_by,
      title: `Zmiana w zamkniętym miesiącu ${monthLabel(c.month)}: ${company?.name ?? 'firma'}`,
      body: `VAT ${fmt(vat)}, ${state.rule.label} ${fmt(tax)} (szacunek).\n${lines.join('\n')}`,
      type: CHANGE_NOTIFICATION_TYPE,
      status: 'unread',
      metadata: { month: c.month, link: `/rozliczenie?month=${c.month}&company=${c.company_id}`, vat_delta: vat, tax_delta: tax, count: rows.length },
    })
  }
  await supabase
    .from('month_closings')
    .update({ items: state.items, current_totals: state.totals, last_check_at: now, updated_at: now })
    .eq('id', c.id)
  return diffs.length
}

/** Szybkie sprawdzenie po zapisie dokumentu: tylko gdy firma ma zamknięty miesiąc. */
export async function checkCompanyIfClosed(companyId: string | null | undefined) {
  if (!companyId) return
  try {
    const supabase = createServiceRoleClient()
    const { count } = await supabase
      .from('month_closings')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('status', 'closed')
    if (count) await checkClosedMonths({ companyId, deadline: Date.now() + 20_000 })
  } catch (e) {
    console.error('[closing] post-write check failed', (e as Error).message)
  }
}
