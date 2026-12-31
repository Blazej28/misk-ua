import { createServiceRoleClient } from '@/lib/supabase/server'
import { monthLabelLower, monthRange, shiftMonth } from '@/lib/months'
import { billingMonths, isVariable, type ServiceSource } from './service-sources'
import { cleanNip } from './validators'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Okresy rozliczone przez faktury biura (audyt Billing Chaos 22.12.2026, CH-B02 i CH-B03).
 * recurring_invoice_periods – co stało się z każdym terminem harmonogramu: wystawiona faktura, świadomie pominięty
 * okres z zerem, konflikt z fakturą ręczną i decyzja biura. sales_invoices.service_client_id + service_months mówią,
 * za którego klienta i które miesiące obsługi jest faktura.
 */

export type PeriodStatus = 'invoiced' | 'skipped_zero' | 'conflict' | 'separate' | 'covered'

export interface PeriodInvoice {
  id: string
  number: string | null
  status: string
}
export interface PeriodConflict {
  run_date: string
  months: string[]
  invoices: PeriodInvoice[]
}

export interface PeriodSchedule {
  id: string
  company_id: string
  buyer_company_id?: string | null
  next_run: string
  frequency: string
  interval_count: number
  sale_date_mode: string
  service_items?: { name: string; source?: ServiceSource | null }[] | null
}

/** Baza odrzuciła drugą fakturę za ten sam okres (wyzwalacz z migracji 494, równoczesny zapis ręczny i cykliczny). */
export const isPeriodTaken = (e: { code?: string; message?: string } | null | undefined) =>
  e?.code === '23P01' && /service_period_taken/.test(e.message ?? '')

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const norm = (s: unknown) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** Miesiące obsługi, które rozlicza faktura z tego terminu (zapisywane na fakturze). */
export function settledMonths(s: PeriodSchedule, saleDate: string): string[] {
  return s.sale_date_mode === 'prev_month_end' || (s.service_items ?? []).some(i => isVariable(i.source))
    ? billingMonths(s.next_run, s.frequency, s.interval_count)
    : [saleDate.slice(0, 7)]
}

export const monthsText = (months: string[]) => months.map(monthLabelLower).join(', ')

const invoiceText = (i: PeriodInvoice) => (i.status === 'draft' ? 'szkic' : (i.number ?? 'bez numeru'))

export const conflictText = (c: PeriodConflict) =>
  `Za okres ${monthsText(c.months)} jest już faktura biura dla tego klienta (${c.invoices.map(invoiceText).join(', ')}). ` +
  'Nowa nie powstała: wybierz „Okres już rozliczony” albo „To osobna usługa – wystaw”.'

/**
 * Faktury tego biura dla klienta, które już rozliczają okres harmonogramu:
 * - powiązane z okresem (z „Fakturowanie biura” → „Wystaw fakturę” albo z tego samego harmonogramu z innym terminem),
 * - ręczne z pozycją o tej samej nazwie za ten okres.
 * Inne usługi, korekty, zaliczki i faktury anulowane nie są konfliktem.
 */
export async function schedulePeriodConflict(
  s: PeriodSchedule,
  saleDate: string,
  filledName: (name: string) => string,
): Promise<PeriodConflict | null> {
  if (!s.buyer_company_id) return null
  const supabase = createServiceRoleClient()
  const { data: buyer, error: bErr } = await supabase
    .from('companies')
    .select('nip')
    .eq('id', s.buyer_company_id)
    .maybeSingle()
  if (bErr) throw new Error(`Dane klienta: ${bErr.message}`)
  const nip = cleanNip(buyer?.nip)
  if (!nip) return null
  const settled = settledMonths(s, saleDate)
  const items = s.service_items ?? []
  const months = [
    ...new Set([...settled, ...(items.some(i => !isVariable(i.source)) ? [saleDate.slice(0, 7)] : [])]),
  ].sort()
  const { data, error } = await allRows(
    supabase
      .from('sales_invoices')
      .select(
        'id, number, status, sale_date, issue_date, recurring_id, recurring_run_date, service_client_id, service_months',
      )
      .eq('company_id', s.company_id)
      .eq('buyer_nip', nip)
      .in('kind', ['VAT', 'UPR'])
      .neq('status', 'cancelled')
      .gte('issue_date', monthRange(shiftMonth(months[0], -1)).from),
  )
  if (error) throw new Error(`Sprawdzenie faktur za ten okres: ${error.message}`)
  const overlaps = (list: unknown, with_: string[]) => Array.isArray(list) && list.some(m => with_.includes(m))
  const hits: PeriodInvoice[] = []
  const byName: NonNullable<typeof data> = []
  for (const inv of data ?? []) {
    if (inv.recurring_id) {
      // Ten sam harmonogram cofnięty na już rozliczony miesiąc; inne harmonogramy klienta to osobne usługi
      if (
        inv.recurring_id === s.id &&
        inv.recurring_run_date !== s.next_run &&
        s.frequency !== 'weekly' &&
        overlaps(inv.service_months, settled)
      )
        hits.push(inv)
    } else if (inv.service_client_id === s.buyer_company_id && Array.isArray(inv.service_months)) {
      if (overlaps(inv.service_months, months)) hits.push(inv)
    } else byName.push(inv)
  }
  if (byName.length && items.length) {
    const { data: rows, error: iErr } = await allRows(
      supabase
        .from('sales_invoice_items')
        .select('invoice_id, name')
        .in(
          'invoice_id',
          byName.map(i => i.id),
        ),
    )
    if (iErr) throw new Error(`Sprawdzenie pozycji faktur za ten okres: ${iErr.message}`)
    // Nazwa z „{okres}” sama mówi, za który miesiąc jest pozycja; bez niej liczy się też miesiąc sprzedaży
    const named = new Map(items.map(i => [norm(filledName(i.name)), /\{okres\}/i.test(i.name)]))
    for (const inv of byName) {
      const month = String(inv.sale_date ?? inv.issue_date ?? '').slice(0, 7)
      if (
        (rows ?? []).some(r => {
          if (r.invoice_id !== inv.id) return false
          const withPeriod = named.get(norm(r.name))
          return withPeriod !== undefined && (withPeriod || months.includes(month))
        })
      )
        hits.push(inv)
    }
  }
  if (!hits.length) return null
  return {
    run_date: s.next_run,
    months: settled,
    invoices: hits.map(({ id, number, status }) => ({ id, number, status })),
  }
}

/** Zapis stanu terminu (jeden wiersz na harmonogram i termin). Zwraca treść błędu albo null. */
export async function savePeriod(
  s: Pick<PeriodSchedule, 'id' | 'company_id' | 'next_run'>,
  row: { status: PeriodStatus; months: string[]; invoice_id?: string; details?: Record<string, unknown> },
): Promise<string | null> {
  const { error } = await createServiceRoleClient()
    .from('recurring_invoice_periods')
    .upsert(
      {
        recurring_id: s.id,
        run_date: s.next_run,
        company_id: s.company_id,
        ...row,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'recurring_id,run_date' },
    )
  return error?.message ?? null
}

/** Konflikty czekające na decyzję biura: id harmonogramu → konflikt dla jego najbliższego terminu. */
export async function openConflicts(
  schedules: { id: string; next_run: string }[],
): Promise<Record<string, PeriodConflict>> {
  if (!schedules.length) return {}
  const { data, error } = await createServiceRoleClient()
    .from('recurring_invoice_periods')
    .select('recurring_id, run_date, months, details')
    .eq('status', 'conflict')
    .in(
      'recurring_id',
      schedules.map(s => s.id),
    )
  // Sam opis konfliktu jest też w last_error, więc lista harmonogramów działa dalej – tylko bez przycisków
  if (error) console.error('[faktury cykliczne] konflikty okresów:', error.message)
  const out: Record<string, PeriodConflict> = {}
  for (const p of data ?? []) {
    if (!schedules.some(s => s.id === p.recurring_id && s.next_run === p.run_date)) continue
    out[p.recurring_id as string] = {
      run_date: p.run_date as string,
      months: (p.months ?? []) as string[],
      invoices: ((p.details as { invoices?: PeriodInvoice[] } | null)?.invoices ?? []) as PeriodInvoice[],
    }
  }
  return out
}

/**
 * Faktura ręczna z „Fakturowanie biura” → „Wystaw fakturę”: powiązanie z klientem i miesiącem oraz faktury,
 * które ten miesiąc już rozliczają. Gdy nabywca na fakturze to inna firma, powiązania nie ma.
 */
export async function manualServiceLink(
  officeId: string,
  buyerNip: unknown,
  raw: unknown,
): Promise<{ row: { service_client_id: string; service_months: string[] }; existing: PeriodInvoice[] } | null> {
  const o = (raw ?? {}) as { client_id?: unknown; month?: unknown }
  if (typeof o.client_id !== 'string' || !o.client_id || !MONTH.test(String(o.month ?? ''))) return null
  const supabase = createServiceRoleClient()
  const { data: client, error } = await supabase.from('companies').select('nip').eq('id', o.client_id).maybeSingle()
  if (error) throw new Error(error.message)
  const nip = cleanNip(client?.nip)
  if (!nip || nip !== cleanNip(buyerNip as string | null)) return null
  const row = { service_client_id: o.client_id, service_months: [String(o.month)] }
  const { data, error: iErr } = await allRows(
    supabase
      .from('sales_invoices')
      .select('id, number, status, service_months')
      .eq('company_id', officeId)
      .eq('service_client_id', o.client_id)
      .eq('buyer_nip', nip)
      .in('kind', ['VAT', 'UPR'])
      .neq('status', 'cancelled'),
  )
  if (iErr) throw new Error(iErr.message)
  const existing = (data ?? [])
    .filter(i => ((i.service_months ?? []) as string[]).includes(row.service_months[0]))
    .map(({ id, number, status }) => ({ id, number, status }))
  return { row, existing }
}
