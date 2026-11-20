import { createServiceRoleClient } from '@/lib/supabase/server'

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Walidacja pól harmonogramu (POST/PUT). */
export function scheduleFields(b: Record<string, unknown>, partial = false) {
  const out: Record<string, unknown> = { updated_at: new Date().toISOString() }
  const has = (k: string) => !partial || k in b
  if (has('name')) out.name = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 200) : null
  if (has('frequency')) {
    if (!['weekly', 'monthly', 'quarterly', 'yearly'].includes(String(b.frequency ?? 'monthly'))) return { error: 'Nieznana częstotliwość' }
    out.frequency = String(b.frequency ?? 'monthly')
  }
  if (has('interval_count')) out.interval_count = Math.min(Math.max(Math.round(Number(b.interval_count ?? 1)) || 1, 1), 12)
  if (has('next_run')) {
    if (!DATE.test(String(b.next_run ?? ''))) return { error: 'Podaj datę pierwszej faktury' }
    out.next_run = String(b.next_run)
    out.anchor_day = Number(String(b.next_run).slice(8, 10))
  }
  if (has('end_date')) {
    const e = String(b.end_date ?? '')
    if (e && !DATE.test(e)) return { error: 'Nieprawidłowa data końca' }
    out.end_date = e || null
  }
  if (has('max_count')) {
    const n = Math.round(Number(b.max_count))
    out.max_count = Number.isFinite(n) && n > 0 ? n : null
  }
  if (has('sale_date_mode'))
    out.sale_date_mode = ['issue', 'prev_month_end', 'month_end'].includes(String(b.sale_date_mode)) ? b.sale_date_mode : 'issue'
  if (has('payment_days')) out.payment_days = Math.min(Math.max(Math.round(Number(b.payment_days ?? 14)) || 0, 0), 365)
  for (const k of ['auto_issue', 'auto_ksef', 'auto_email', 'active']) if (k in b) out[k] = !!b[k]
  if (!partial && !('auto_issue' in b)) out.auto_issue = true
  if (!partial && !out.name) delete out.name
  return out as Record<string, unknown> & { name?: string | null }
}

export async function loadSchedule(id: string) {
  const { data } = await createServiceRoleClient().from('recurring_invoices').select('*').eq('id', id).maybeSingle()
  return data
}
