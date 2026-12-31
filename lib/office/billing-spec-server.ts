import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { currentMonth, shiftMonth } from '@/lib/months'
import {
  generateFromSchedule,
  nextRunDate,
  saleDateFor,
  serviceInvoiceLines,
  specBase,
  fillPeriod,
  type PeriodDecision,
  type RunResult,
  type Schedule,
} from '@/lib/invoicing/recurring'
import {
  schedulePeriodConflict,
  settledMonths,
  type PeriodConflict,
  type PeriodSchedule,
} from '@/lib/invoicing/service-periods'
import { measureClientDetailed } from '@/lib/invoicing/service-measure'
import { isVariable } from '@/lib/invoicing/service-sources'
import type { PendingTime } from './time-approvals-core'
import {
  buildBillingSpec,
  notBilledTime,
  replayDifferences,
  type BillingSpec,
  type NotBilled,
} from './billing-spec-core'
import { priceVersions, specHash, type PriceVersionRow } from './billing-spec-store'

/**
 * Ekran „Specyfikacja faktury” (Fakturowanie biura). Usługa = cennik klienta (harmonogram faktury cyklicznej biura),
 * zobowiązanie = usługa + termin okresu. Szkic powstaje tą samą drogą co z automatu (generateFromSchedule), więc
 * ręcznie i automatycznie nie wyjdą dwie faktury za ten sam okres.
 */

const db = () => createServiceRoleClient()
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> | [] => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`)
  return r.data ?? []
}

const monthsOf = (s: Schedule) =>
  settledMonths(s as unknown as PeriodSchedule, saleDateFor(s.next_run, s.sale_date_mode))

/** Termin harmonogramu, który rozlicza podany miesiąc (do 3 lat wstecz i roku naprzód); null = żaden. */
export function runForMonth(s: Schedule, month: string): string | null {
  if (s.frequency === 'weekly') return null
  for (let k = 0; k <= 36; k++)
    for (const n of k === 0 ? [0] : k <= 12 ? [-k, k] : [-k]) {
      const run = nextRunDate(s.next_run, s.frequency, n * s.interval_count, s.anchor_day)
      if (monthsOf({ ...s, next_run: run }).includes(month)) return run
    }
  return null
}

export interface SpecInvoice {
  id: string
  number: string | null
  status: string
  kind: string
  issue_date: string | null
  net_total: number
  vat_total: number
  gross_total: number
  ksef_status: string | null
  ksef_number: string | null
  payment_status: string | null
}
const INVOICE_COLS =
  'id, number, status, kind, issue_date, net_total, vat_total, gross_total, ksef_status, ksef_number, payment_status'

export interface SpecHistoryRow {
  id: string
  run_date: string
  months: string[]
  net: number
  gross: number
  price_version: number | null
  created_at: string
  invoice: { id: string; number: string | null; status: string } | null
}

export interface SpecView {
  services: { id: string; name: string; active: boolean; frequency: string }[]
  service: string | null
  month: string
  months: string[]
  run_date: string | null
  next_run: string | null
  spec: BillingSpec | null
  /** saved – zapisana przy fakturze, preview – policzona teraz. */
  origin: 'saved' | 'preview' | null
  hash: string | null
  /** Czy zapisana kalkulacja przeliczona dziś daje te same kwoty. */
  replay_ok: boolean | null
  invoice: SpecInvoice | null
  corrections: SpecInvoice[]
  /** Szkic albo faktura ma inne kwoty niż specyfikacja (zmieniono ją ręcznie). */
  invoice_differs: boolean
  conflict: PeriodConflict | null
  pending: PendingTime[]
  not_billed: NotBilled[]
  /** Dlaczego nie można teraz utworzyć szkicu: okres trwa, wcześniejszy termin czeka, wszystko wychodzi na zero. */
  blocked: 'early' | 'later' | 'zero' | 'weekly' | null
  period_status: string | null
  /** Osoba i notatka z wpisów czasu, które są dowodem godzin. */
  entries: Record<string, { person: string; note: string | null }>
  price_versions: PriceVersionRow[]
  history: SpecHistoryRow[]
}

async function loadServices(officeId: string, clientId: string): Promise<Schedule[]> {
  const rows = must(
    await db()
      .from('recurring_invoices')
      .select('*')
      .eq('company_id', officeId)
      .eq('buyer_company_id', clientId)
      .is('template_invoice_id', null)
      .order('active', { ascending: false })
      .order('created_at', { ascending: false }),
    'Cennik klienta',
  ) as Schedule[]
  return rows.filter(s => Array.isArray(s.service_items) && s.service_items.length)
}

async function invoiceForRun(recurringId: string, run: string): Promise<SpecInvoice | null> {
  const r = await db()
    .from('sales_invoices')
    .select(INVOICE_COLS)
    .eq('recurring_id', recurringId)
    .eq('recurring_run_date', run)
    .neq('status', 'cancelled')
    .maybeSingle()
  if (r.error) throw new Error(`Faktura za okres: ${r.error.message}`)
  return r.data as SpecInvoice | null
}

/** Korekty faktury i korekty tych korekt. */
async function correctionsOf(officeId: string, invoiceId: string): Promise<SpecInvoice[]> {
  const out: SpecInvoice[] = []
  for (let next = [invoiceId]; next.length;) {
    const rows = must(
      await allRows(
        db()
          .from('sales_invoices')
          .select(INVOICE_COLS)
          .eq('company_id', officeId)
          .neq('status', 'cancelled')
          .in('corrected_invoice_id', next),
      ),
      'Korekty',
    ) as SpecInvoice[]
    const fresh = rows.filter(r => !out.some(o => o.id === r.id))
    out.push(...fresh)
    next = fresh.map(r => r.id)
  }
  return out
}

interface SpecRow {
  id: string
  run_date: string
  months: string[]
  net: number
  gross: number
  invoice_id: string | null
  snapshot: BillingSpec
  created_at: string
}

/** Harmonogram ustawiony na wybrany termin; pozycje jednorazowe należą do najbliższej faktury albo do tej, na której już były. */
const atRun = (s: Schedule, run: string, saved?: SpecRow): Schedule => ({
  ...s,
  next_run: run,
  extra_items: run === s.next_run ? s.extra_items : (saved?.snapshot.extras ?? []),
})

export async function billingSpecView(
  officeId: string,
  clientId: string,
  o: { service?: string | null; month?: string | null } = {},
): Promise<SpecView> {
  const month = o.month ?? shiftMonth(currentMonth(), -1)
  const services = await loadServices(officeId, clientId)
  const s = services.find(x => x.id === o.service) ?? services[0]
  const view: SpecView = {
    services: services.map(x => ({
      id: x.id,
      name: String(x.name ?? ''),
      active: !!x.active,
      frequency: x.frequency,
    })),
    service: s?.id ?? null,
    month,
    months: [],
    run_date: null,
    next_run: s?.next_run ?? null,
    spec: null,
    origin: null,
    hash: null,
    replay_ok: null,
    invoice: null,
    corrections: [],
    invoice_differs: false,
    conflict: null,
    pending: [],
    not_billed: [],
    blocked: null,
    period_status: null,
    entries: {},
    price_versions: [],
    history: [],
  }
  if (!s) return view
  const [versions, rowsRes] = await Promise.all([
    priceVersions(s.id),
    db()
      .from('office_invoice_specs')
      .select('id, run_date, months, net, gross, invoice_id, snapshot, created_at')
      .eq('recurring_id', s.id)
      .order('created_at', { ascending: false })
      .limit(60),
  ])
  const rows = must(rowsRes, 'Historia specyfikacji') as SpecRow[]
  view.price_versions = versions
  view.history = await historyOf(rows)

  const run = runForMonth(s, month)
  if (!run) return { ...view, blocked: s.frequency === 'weekly' ? 'weekly' : 'later' }
  const at = atRun(
    s,
    run,
    rows.find(r => r.run_date === run),
  )
  const saleDate = saleDateFor(run, s.sale_date_mode)
  view.run_date = run
  view.months = monthsOf(at)
  view.invoice = await invoiceForRun(s.id, run)

  if (view.invoice) {
    const inv = view.invoice
    const saved = rows.find(r => r.run_date === run && r.invoice_id === inv.id)
    view.corrections = await correctionsOf(officeId, inv.id)
    if (saved) {
      view.spec = saved.snapshot
      view.origin = 'saved'
      view.replay_ok = replayDifferences(saved.snapshot).length === 0
      view.invoice_differs =
        Number(inv.net_total) !== saved.snapshot.totals.net || Number(inv.gross_total) !== saved.snapshot.totals.gross
    }
  } else {
    const variable = (s.service_items ?? []).some(i => isVariable(i.source))
    const [lines, base, conflict, period] = await Promise.all([
      serviceInvoiceLines(at, run),
      specBase(at, saleDate, view.months),
      schedulePeriodConflict(at as unknown as PeriodSchedule, saleDate, n => fillPeriod(n, saleDate)),
      db()
        .from('recurring_invoice_periods')
        .select('status')
        .eq('recurring_id', s.id)
        .eq('run_date', run)
        .maybeSingle(),
    ])
    if (period.error) throw new Error(`Stan okresu: ${period.error.message}`)
    // Cennik z samą stałą opłatą niczego nie mierzy; tu mierzymy tylko po to, żeby pokazać godziny poza fakturą
    const info = variable ? null : await measureClientDetailed(clientId, view.months, officeId)
    const spec = buildBillingSpec({
      ...base,
      measured: info?.measured ?? lines.measured,
      evidence: info?.evidence ?? lines.evidence,
    })
    view.spec = spec
    view.origin = 'preview'
    view.hash = specHash(spec)
    view.conflict = conflict
    view.pending = lines.pending
    view.period_status = (period.data?.status as string | undefined) ?? null
    view.not_billed = notBilledTime(spec)
    view.blocked =
      variable && view.months[view.months.length - 1] >= currentMonth()
        ? 'early'
        : run > s.next_run
          ? 'later'
          : !spec.lines.some(l => l.quantity > 0)
            ? 'zero'
            : null
  }
  view.entries = await entryDetails((view.spec?.evidence?.time ?? []).map(t => t.id))
  return view
}

async function historyOf(rows: SpecRow[]): Promise<SpecHistoryRow[]> {
  const ids = [...new Set(rows.map(r => r.invoice_id).filter((x): x is string => !!x))]
  const invoices = ids.length
    ? (must(
        await rowsIn(ids, part => db().from('sales_invoices').select('id, number, status').in('id', part)),
        'Faktury',
      ) as {
        id: string
        number: string | null
        status: string
      }[])
    : []
  const byId = new Map(invoices.map(i => [i.id, i]))
  return rows.map(r => ({
    id: r.id,
    run_date: r.run_date,
    months: r.months,
    net: Number(r.net),
    gross: Number(r.gross),
    price_version: r.snapshot.price.version,
    created_at: r.created_at,
    invoice: (r.invoice_id && byId.get(r.invoice_id)) || null,
  }))
}

/** Kto i z jaką notatką wpisał czas; usuniętych wpisów nie ma w wyniku. */
async function entryDetails(ids: string[]): Promise<SpecView['entries']> {
  if (!ids.length) return {}
  const rows = must(
    await rowsIn(ids, part =>
      db().from('office_time_entries').select('id, note, users:user_id (name, email)').in('id', part),
    ),
    'Wpisy czasu',
  ) as unknown as { id: string; note: string | null; users: { name: string | null; email: string | null } | null }[]
  return Object.fromEntries(
    rows.map(r => [r.id, { person: r.users?.name || r.users?.email || 'Bez nazwy', note: r.note?.trim() || null }]),
  )
}

/**
 * Szkic faktury dokładnie z tej kalkulacji, którą osoba widziała (hash). Gdy faktura za okres już jest (ponowienie po
 * utraconej odpowiedzi, drugie okno, automat), zwraca ją zamiast tworzyć drugą. Niczego nie wystawia ani nie wysyła.
 */
export async function createDraftFromSpec(
  officeId: string,
  clientId: string,
  o: { service: string; month: string; hash: string; userId: string; decision?: PeriodDecision },
): Promise<RunResult & { existing?: boolean }> {
  const s = (await loadServices(officeId, clientId)).find(x => x.id === o.service)
  if (!s) return { error: 'Nie ma już tego cennika klienta – odśwież stronę' }
  const run = runForMonth(s, o.month)
  if (!run || run > s.next_run) return { error: 'Najpierw rozlicz wcześniejszy okres tej usługi' }
  const existing = async () => {
    const inv = await invoiceForRun(s.id, run)
    return inv ? { invoiceId: inv.id, number: inv.number ?? undefined, existing: true } : null
  }
  const before = await existing()
  if (before) return before
  let saved: SpecRow | undefined
  if (run !== s.next_run) {
    const r = await db()
      .from('office_invoice_specs')
      .select('snapshot')
      .eq('recurring_id', s.id)
      .eq('run_date', run)
      .order('created_at', { ascending: false })
      .limit(1)
    saved = (must(r, 'Historia specyfikacji') as unknown as SpecRow[])[0]
  }
  const r = await generateFromSchedule(
    { ...atRun(s, run, saved), auto_issue: false, auto_ksef: false, auto_email: false },
    o.decision,
    undefined,
    { hash: o.hash, userId: o.userId },
  )
  return r.invoiceId || r.skipped || r.conflict || r.changed ? r : ((await existing()) ?? r)
}
