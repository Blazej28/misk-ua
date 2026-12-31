import { HOME_CURRENCY } from '@/lib/invoicing/home-currency'
import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { readLogged } from '@/lib/supabase/checked'
import { demoCompanySet } from '@/lib/demo/guard'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { emailConfigured } from '@/lib/email/send'
import { sendInvoicesToKsef } from '@/lib/ksef/send-invoices'
import { buildInvoice, issueInvoice, saveItems, type InvoiceInput } from './invoice-service'
import { getPricing, getUsage, previousMonth, usageLines, cleanUsageItems } from '@/lib/billing/usage'
import { applyNgoPlan } from '@/lib/billing/ngo-plan'
import { ngoPlanForCompany } from '@/lib/billing/ngo-plan-server'
import { getVatRate } from './vat'
import { referralDeductionsFor, recordInvoiceLines } from '@/lib/referral-program/server'
import { invoiceDeductions } from '@/lib/referral-program/core'
import { REF_TEXTS } from '@/lib/referral-program/texts'
import { monthLabelLower } from '@/lib/months'
import {
  billingMonths,
  includedFor,
  isVariable,
  lineQuantity,
  WEEKLY_VARIABLE_ERROR,
  type Measured,
  type ServiceSource,
} from './service-sources'
import { round2 } from '@/lib/utils'
import { measureForIssue } from './service-measure'
import { pendingTimeText, type PendingTime } from '@/lib/office/time-approvals-core'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows, chunks, fetchAll } from '@/lib/supabase/fetch-all'
import { invoiceItemsProblem } from './item-consistency'
import {
  conflictText,
  isPeriodTaken,
  savePeriod,
  schedulePeriodConflict,
  settledMonths,
  type PeriodConflict,
  type PeriodSchedule,
} from './service-periods'
import { dueDateByRule } from './payment-terms'
import { buildBillingSpec, type BillingSpec, type PriceMode, type SpecEvidence } from '@/lib/office/billing-spec-core'
import { currentPriceVersion, saveInvoiceSpec, specHash } from '@/lib/office/billing-spec-store'
import { paymentRuleForBuyer } from './payment-terms-server'
import {
  appBaseUrl,
  companyTemplates,
  ensureShareToken,
  renderTemplate,
  withPaymentLine,
  sendInvoiceMessage,
  templateVars,
} from './invoice-email'
import { todayInCountry } from '@/lib/today'

/**
 * Faktury cykliczne: harmonogram (recurring_invoices) powiela fakturę wzorcową
 * w dniu next_run — opcjonalnie od razu wystawia, wysyła do KSeF i e-mailem.
 */

export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly'
export type SaleDateMode = 'issue' | 'prev_month_end' | 'month_end'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()

export function addDays(date: string, n: number): string {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}

/** Następny termin; dla miesięcy dzień „kotwicy” (np. 31) przycinamy do końca krótszego miesiąca. */
export function nextRunDate(date: string, freq: Frequency, interval = 1, anchorDay?: number | null): string {
  if (freq === 'weekly') return addDays(date, 7 * interval)
  const months = (freq === 'monthly' ? 1 : freq === 'quarterly' ? 3 : 12) * interval
  const d = new Date(date + 'T12:00:00Z')
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth() + months
  const ty = y + Math.floor(m / 12)
  const tm = ((m % 12) + 12) % 12
  const day = Math.min(anchorDay || d.getUTCDate(), lastDay(ty, tm))
  return iso(new Date(Date.UTC(ty, tm, day, 12)))
}

export function saleDateFor(issue: string, mode: SaleDateMode): string {
  const d = new Date(issue + 'T12:00:00Z')
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth()
  if (mode === 'prev_month_end') return iso(new Date(Date.UTC(y, m, 0, 12)))
  if (mode === 'month_end') return iso(new Date(Date.UTC(y, m, lastDay(y, m), 12)))
  return issue
}

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  weekly: 'co tydzień',
  monthly: 'co miesiąc',
  quarterly: 'co kwartał',
  yearly: 'co rok',
}

export type Schedule = Record<string, unknown> & {
  id: string
  company_id: string
  template_invoice_id: string | null
  frequency: Frequency
  interval_count: number
  next_run: string
  anchor_day: number | null
  end_date: string | null
  max_count: number | null
  generated_count: number
  sale_date_mode: SaleDateMode
  payment_days: number
  auto_issue: boolean
  auto_ksef: boolean
  auto_email: boolean
  usage_company_id?: string | null
  usage_items?: string[] | null
  buyer_company_id?: string | null
  service_items?: ServiceItem[] | null
  buyer_email?: string | null
  service_exemption_basis?: string | null
  extra_items?: ServiceItem[] | null
  /** Ceny w cenniku klienta: 'net' (domyślnie) albo 'gross' */
  service_price_mode?: PriceMode | null
}

/** Pozycja faktury za usługi biura (harmonogram bez faktury wzorcowej). */
export interface ServiceItem {
  name: string
  quantity: number
  unit: string
  unit_price: number
  vat_rate: string
  /** Skąd ilość: 'fixed' (brak = stała) albo licznik liczony za okres (dokumenty, czas, spotkania…). */
  source?: ServiceSource | null
  /** Ile jednostek jest wliczonych w abonament (zmienne pozycje: na fakturę idzie nadwyżka). */
  included?: number | null
}

export interface ServiceLine extends ServiceItem {
  /** Zmierzona ilość w okresie (zmienne pozycje). */
  measured?: number
  /** Pozycja jednorazowa dopisana do najbliższej faktury. */
  extra?: boolean
}

/**
 * Pozycje najbliższej faktury biura: stałe, zmienne (ilość policzona za okres rozliczenia, pomijane gdy 0)
 * i jednorazowe dopisane do najbliższej faktury. Limit w abonamencie jest na miesiąc, więc przy fakturze
 * za kilka miesięcy (co kwartał, co rok) mnoży się przez ich liczbę. pending: przy pozycji „Czas w programie” miesiące
 * z czasem z licznika, którego biuro jeszcze nie zatwierdziło (nie ma go w liniach).
 */
export async function serviceInvoiceLines(
  s: Pick<
    Schedule,
    'company_id' | 'buyer_company_id' | 'service_items' | 'extra_items' | 'frequency' | 'interval_count'
  >,
  issueDate: string,
): Promise<{
  lines: ServiceLine[]
  months: string[]
  pending: PendingTime[]
  measured: Measured
  evidence?: SpecEvidence
}> {
  const items = s.service_items ?? []
  let measured: Measured = {}
  let evidence: SpecEvidence | undefined
  let months: string[] = []
  let pending: PendingTime[] = []
  if (s.buyer_company_id && items.some(i => isVariable(i.source))) {
    const r = await measureForIssue(s.buyer_company_id, issueDate, s.frequency, s.interval_count, s.company_id)
    measured = r.measured
    months = r.months
    if (items.some(i => i.source === 'program_time')) pending = r.pending ?? []
    evidence = r.evidence
  }
  const lines: ServiceLine[] = []
  for (const i of items) {
    const quantity = lineQuantity(i, measured, months.length)
    if (isVariable(i.source)) {
      if (quantity <= 0) continue
      const included = includedFor(i, months.length)
      lines.push({ ...i, quantity, included, measured: Number(measured[i.source as ServiceSource] ?? 0) })
    } else lines.push({ ...i, source: 'fixed' })
  }
  for (const e of s.extra_items ?? []) lines.push({ ...e, source: 'fixed', extra: true })
  return { lines, months, pending, measured, evidence }
}

const MONTHS = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
]

/** „{okres}” w nazwie pozycji → miesiąc sprzedaży, np. „październik 2026”. */
export function fillPeriod(name: string, saleDate: string): string {
  const d = new Date(saleDate + 'T12:00:00Z')
  return name.replace(/\{okres\}/gi, `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`)
}

/**
 * Faktura za usługi biura: dane nabywcy z karty firmy-klienta (aktualne w dniu wystawienia),
 * konto bankowe domyślne wystawcy, pozycje z harmonogramu.
 */
async function serviceTemplate(s: Schedule): Promise<
  | {
      tpl: Record<string, unknown>
      items: Record<string, unknown>[]
      lines: ServiceLine[]
      months: string[]
      measured: Measured
      evidence?: SpecEvidence
    }
  | { error: string }
  | { zero: true; months: string[] }
> {
  const supabase = createServiceRoleClient()
  const [{ data: buyer }, { data: acc }] = await Promise.all([
    supabase
      .from('companies')
      .select('name, nip, street, address, postal_code, city, deleted_at')
      .eq('id', s.buyer_company_id!)
      .maybeSingle(),
    supabase
      .from('company_bank_accounts')
      .select('id')
      .eq('company_id', s.company_id)
      .order('is_default', { ascending: false })
      .limit(1),
  ])
  if (!buyer || buyer.deleted_at) return { error: 'Firma-klient została usunięta' }
  let lines: ServiceLine[]
  let months: string[]
  let measured: Measured
  let evidence: SpecEvidence | undefined
  try {
    const r = await serviceInvoiceLines(s, s.next_run)
    // Bez tego faktura poszłaby po cichu bez przepracowanych godzin, a termin przeszedłby dalej
    if (r.pending.length) return { error: pendingTimeText(r.pending, monthLabelLower) }
    ;({ lines, months, measured, evidence } = r)
  } catch (e) {
    return { error: (e as Error).message }
  }
  const items = lines.map(({ name, quantity, unit, unit_price, vat_rate }) => ({
    name,
    quantity,
    unit,
    unit_price,
    vat_rate,
  }))
  // Tylko pozycje zmienne i zmierzone zero (błąd pomiaru to wyjątek wyżej): okres bez opłaty, a nie awaria
  if (!items.length && (s.service_items ?? []).some(i => isVariable(i.source))) return { zero: true, months }
  if (!items.length) return { error: 'Harmonogram nie ma pozycji do zafakturowania w tym okresie' }
  return {
    tpl: {
      currency: 'UAH',
      calc_from: s.service_price_mode === 'gross' ? 'gross' : 'net',
      payment_method: 'transfer',
      bank_account_id: acc?.[0]?.id ?? null,
      buyer_id_type: 'NIP',
      buyer_nip: buyer.nip,
      buyer_name: buyer.name,
      buyer_address: buyer.street || buyer.address || null,
      buyer_postal_code: buyer.postal_code,
      buyer_city: buyer.city,
      buyer_country: 'UA',
      buyer_email: s.buyer_email ?? null,
      exemption_basis: s.service_exemption_basis ?? null,
    },
    items,
    lines,
    months,
    measured,
    evidence,
  }
}

/** Część specyfikacji znana przed pomiarem: cennik z numerem wersji, termin i okres. */
export async function specBase(s: Schedule, saleDate: string, months: string[]) {
  const items = (s.service_items ?? []) as ServiceItem[]
  const mode: PriceMode = s.service_price_mode === 'gross' ? 'gross' : 'net'
  return {
    service: String(s.name ?? ''),
    run_date: s.next_run,
    sale_date: saleDate,
    period: fillPeriod('{okres}', saleDate),
    months,
    price: { ...(await currentPriceVersion(s.id, mode, items)), mode, items },
    extras: s.extra_items ?? [],
  }
}

/** Faktura na termin starsza niż tyle pochodzi z przerwanego przebiegu i można ją dokończyć. */
const RESUME_AFTER_MS = 10 * 60_000

interface RunInvoice {
  id: string
  status: string
  number: string | null
  ksef_status: string | null
  currency: string | null
  buyer_email: string | null
}

export interface RunResult {
  invoiceId?: string
  number?: string
  error?: string
  /** Okres świadomie bez faktury (zero do zapłaty albo rozliczony inną fakturą); termin przesunięty */
  skipped?: boolean
  /** Jest już inna faktura za ten okres – biuro musi zdecydować */
  conflict?: PeriodConflict
  /** Szkic jest, ale nie dostał numeru; termin zostaje do ponowienia */
  notIssued?: boolean
  /** Kwoty zmieniły się od podglądu specyfikacji (nowy dokument, wpis czasu, cennik) – trzeba obejrzeć ją jeszcze raz */
  changed?: boolean
}

/** Szkic z ekranu „Specyfikacja faktury”: tylko dokładnie ta kalkulacja, którą widziała osoba. */
export interface SpecRequest {
  hash: string
  userId: string
}

/** Decyzja biura przy konflikcie: 'skip' – okres rozliczony inną fakturą, 'separate' – osobna usługa, wystaw. */
export type PeriodDecision = 'skip' | 'separate'

/** Przesuwa harmonogram na następny termin. Zwraca treść błędu albo null. */
async function moveSchedule(s: Schedule, count: number, patch: Record<string, unknown>): Promise<string | null> {
  const next = nextRunDate(s.next_run, s.frequency, s.interval_count, s.anchor_day)
  const finished = (s.max_count && count >= s.max_count) || (s.end_date && next > s.end_date)
  const now = new Date().toISOString()
  // Warunek na next_run: dwa przebiegi kończące ten sam termin przesuną harmonogram tylko raz
  const { error } = await createServiceRoleClient()
    .from('recurring_invoices')
    .update({ generated_count: count, next_run: next, active: !finished, last_run_at: now, updated_at: now, ...patch })
    .eq('id', s.id)
    .eq('next_run', s.next_run)
  return error ? `Nie przesunięto terminu: ${error.message}` : null
}

/** Pozycje jednorazowe, których nie ma na fakturze (dopisane po jej powstaniu) – zostają na następną. */
function extrasNotOn(extras: ServiceItem[], items: Record<string, unknown>[], saleDate: string): ServiceItem[] {
  const left = [...items]
  return extras.filter(e => {
    const i = left.findIndex(
      x =>
        x.name === fillPeriod(e.name, saleDate) &&
        Number(x.quantity) === Number(e.quantity) &&
        Number(x.unit_price) === Number(e.unit_price),
    )
    if (i >= 0) left.splice(i, 1)
    return i < 0
  })
}

/**
 * Tworzy jedną fakturę z harmonogramu (na dzień next_run) i przesuwa harmonogram.
 * Termin przesuwa się tylko, gdy okres jest załatwiony: faktura kompletna (i wystawiona, jeśli ma się wystawiać sama)
 * albo świadomie pominięta. Po awarii następny przebieg dokańcza tę samą fakturę.
 */
export async function generateFromSchedule(
  s: Schedule,
  decision?: PeriodDecision,
  today = todayInCountry(),
  request?: SpecRequest,
): Promise<RunResult> {
  const supabase = createServiceRoleClient()
  const fail = async (error: string): Promise<RunResult> => {
    // Błąd przy tworzeniu szkicu ze specyfikacji widzi od razu osoba; to nie jest awaria harmonogramu
    if (!request)
      await supabase
        .from('recurring_invoices')
        .update({ last_error: error, last_run_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('id', s.id)
    return { error }
  }
  const isService = !s.template_invoice_id && !!s.buyer_company_id
  const period = s as unknown as PeriodSchedule
  const issueDate = s.next_run
  const saleDate = saleDateFor(issueDate, s.sale_date_mode)
  const months = isService ? settledMonths(period, saleDate) : []
  if (isService && s.frequency === 'weekly' && (s.service_items ?? []).some(i => isVariable(i.source)))
    return fail(WEEKLY_VARIABLE_ERROR)

  // Faktura na ten termin z przerwanego przebiegu: dokańczamy ją zamiast tworzyć drugą
  const { data: found, error: foundErr } = await supabase
    .from('sales_invoices')
    .select(
      'id, status, number, kind, correction_type, ksef_status, currency, buyer_email, net_total, gross_total, order_total, created_at',
    )
    .eq('recurring_id', s.id)
    .eq('recurring_run_date', s.next_run)
    .neq('status', 'cancelled')
    .maybeSingle()
  if (foundErr) return fail(`Nie udało się odczytać faktury na termin ${s.next_run}: ${foundErr.message}`)
  // Świeża faktura: równoległy przebieg (cron albo „Utwórz teraz”) właśnie ją kończy – nie wchodzimy mu w drogę
  if (found && Date.now() - new Date(found.created_at as string).getTime() < RESUME_AFTER_MS)
    return { error: 'Faktura na ten termin już powstała – odśwież listę' }

  // „Utwórz teraz” przed końcem okresu policzyłoby dokumenty i godziny tylko do dziś, a termin poszedłby dalej –
  // reszta miesiąca nie trafiłaby na żadną fakturę. Bez zapisu w last_error: harmonogram działa, to tylko za wcześnie.
  if (isService && !found && (s.service_items ?? []).some(i => isVariable(i.source))) {
    const last = billingMonths(s.next_run, s.frequency, s.interval_count).at(-1)!
    if (last >= today.slice(0, 7))
      return {
        error: `Za wcześnie: ${monthLabelLower(last)} jeszcze się nie skończył, a ta faktura liczy dokumenty i godziny za cały okres. Powstanie sama ${s.next_run}.`,
      }
  }

  let separate = false
  // Druga faktura za ten sam okres (np. wystawiona ręcznie): jawny konflikt do decyzji biura (CH-B03)
  if (isService && found?.status !== 'issued') {
    let conflict: PeriodConflict | null
    try {
      conflict = await schedulePeriodConflict(period, saleDate, name => fillPeriod(name, saleDate))
    } catch (e) {
      return fail((e as Error).message)
    }
    if (decision === 'skip') {
      if (!conflict) return { error: 'Nie ma już innej faktury za ten okres – odśwież listę' }
      const err = await savePeriod(s, {
        status: 'covered',
        months: conflict.months,
        details: { invoices: conflict.invoices },
      })
      if (err) return fail(`Nie zapisano decyzji: ${err}`)
      const moveErr = await moveSchedule(s, Number(s.generated_count ?? 0), { last_error: null })
      return moveErr ? { error: moveErr } : { skipped: true }
    }
    if (conflict) {
      const { data: saved, error: savedErr } = await supabase
        .from('recurring_invoice_periods')
        .select('status')
        .eq('recurring_id', s.id)
        .eq('run_date', s.next_run)
        .maybeSingle()
      if (savedErr) return fail(`Nie udało się odczytać decyzji o okresie: ${savedErr.message}`)
      if (decision === 'separate' || saved?.status !== 'separate') {
        const err = await savePeriod(s, {
          status: decision === 'separate' ? 'separate' : 'conflict',
          months: conflict.months,
          details: { invoices: conflict.invoices },
        })
        if (err) return fail(`Nie zapisano konfliktu okresu: ${err}`)
      }
      separate = decision === 'separate' || saved?.status === 'separate'
      if (!separate) return { ...(await fail(conflictText(conflict))), conflict }
    }
  }

  let resumedItems: Record<string, unknown>[] = []
  if (found) {
    try {
      resumedItems = await fetchAll((from, to) =>
        supabase.from('sales_invoice_items').select('*').eq('invoice_id', found.id).order('id').range(from, to),
      )
    } catch (e) {
      return fail(`Nie udało się odczytać pozycji faktury na termin ${s.next_run}: ${(e as Error).message}`)
    }
    if (found.status !== 'draft' || !invoiceItemsProblem(found, resumedItems))
      return finishRun(s, found as unknown as RunInvoice, {
        resumed: true,
        note: null,
        months,
        extraItems: extrasNotOn(s.extra_items ?? [], resumedItems, saleDate),
      })
  }

  let tpl: Record<string, any> | null = null
  let items: Record<string, any>[] | null = null
  let details: Record<string, unknown> | undefined
  let measure: { measured: Measured; evidence?: SpecEvidence } | null = null
  if (isService) {
    const r = await serviceTemplate(s)
    if ('error' in r) return fail(r.error)
    if ('zero' in r) {
      if (found) return fail(`Na termin ${s.next_run} jest niepełny szkic, a okres wychodzi na zero – usuń ten szkic`)
      const err = await savePeriod(s, { status: 'skipped_zero', months: r.months })
      if (err) return fail(`Nie zapisano okresu bez opłaty: ${err}`)
      const moveErr = await moveSchedule(s, Number(s.generated_count ?? 0), { last_error: null })
      return moveErr ? { error: moveErr } : { skipped: true }
    }
    tpl = r.tpl
    items = r.items
    details = { lines: r.lines, measured_months: r.months }
    measure = { measured: r.measured, evidence: r.evidence }
  } else {
    if (!s.template_invoice_id) return fail('Faktura wzorcowa została usunięta')
    const [{ data: t }, { data: its }] = await Promise.all([
      supabase.from('sales_invoices').select('*').eq('id', s.template_invoice_id).maybeSingle(),
      supabase
        .from('sales_invoice_items')
        .select('*')
        .eq('invoice_id', s.template_invoice_id)
        .eq('is_before', false)
        .order('position'),
    ])
    tpl = t
    items = its
  }
  if (!tpl) return fail('Faktura wzorcowa została usunięta')

  const templateItems = (items ?? []).map(i => ({
    product_id: i.product_id ?? null,
    name: isService ? fillPeriod(String(i.name), saleDate) : i.name,
    pkwiu: i.pkwiu ?? null,
    gtu: i.gtu ?? null,
    unit: i.unit,
    quantity: i.quantity,
    unit_price: i.unit_price,
    discount_pct: i.discount_pct ?? 0,
    vat_rate: i.vat_rate,
  }))

  // Zużycie firmy-klienta za poprzedni miesiąc (faktury, WhatsApp, tokeny AI) jako dodatkowe pozycje.
  // Ceny z cennika wystawcy są netto; stawka VAT jak w pierwszej pozycji wzoru (abonament).
  const usageItems = cleanUsageItems(s.usage_items)
  let usageNote: string | null = null
  if (s.usage_company_id && usageItems.length > 0) {
    try {
      const month = previousMonth(issueDate)
      const [rawUsage, rawPricing, plan] = await Promise.all([
        getUsage(s.usage_company_id, month),
        getPricing(s.company_id),
        ngoPlanForCompany(s.usage_company_id, month),
      ])
      // Organizacje na uproszczonej ewidencji: plan NGO (abonament z planu, limity odczytów i tokenów w cenie)
      const { usage, pricing } = applyNgoPlan(rawUsage, rawPricing, plan)
      const vat = String(items?.[0]?.vat_rate ?? DEFAULT_VAT)
      const gross = tpl.calc_from === 'gross'
      for (const l of usageLines(usageItems, usage, pricing, month)) {
        if (plan && l.item === 'subscription') l.name = `${plan.name} (${month.slice(5, 7)}/${month.slice(0, 4)})`
        const price = gross
          ? Math.round(l.unit_price * (1 + getVatRate(vat).percent / 100) * 10000) / 10000
          : l.unit_price
        templateItems.push({
          product_id: null,
          name: l.name,
          pkwiu: null,
          gtu: null,
          unit: l.unit,
          quantity: l.quantity,
          unit_price: price,
          discount_pct: 0,
          vat_rate: vat,
        })
      }
    } catch (e) {
      usageNote = `Nie doliczono zużycia: ${(e as Error).message}`
    }
  }

  // Program polecający (tylko faktury MiSK): rabat poleconej firmy i odliczenie prowizji polecającego, najwyżej do zera
  const referralLines: { kind: 'discount' | 'credit'; codeId: string | null; amountNet: number; currency: string }[] =
    []
  try {
    const ded = await referralDeductionsFor(s.company_id, s.buyer_company_id ?? s.usage_company_id ?? null)
    if (ded) {
      const vat = String(templateItems[0]?.vat_rate ?? '20')
      const gross = tpl.calc_from === 'gross'
      const toNet = (v: number) => (gross ? round2(v / (1 + getVatRate(vat).percent / 100)) : v)
      const subtotal = templateItems.reduce(
        (sum, i) => sum + Number(i.quantity) * Number(i.unit_price) * (1 - Number(i.discount_pct ?? 0) / 100),
        0,
      )
      const { discount, credit } = invoiceDeductions(
        subtotal,
        ded.discountPct,
        gross ? Infinity : (ded.credit?.balance ?? 0),
      )
      // Saldo jest netto: przy fakturze od brutto przeliczamy je na brutto, żeby odjąć tyle samo netto
      const creditAmount =
        gross && ded.credit
          ? Math.min(round2(ded.credit.balance * (1 + getVatRate(vat).percent / 100)), round2(subtotal - discount))
          : credit
      const line = (name: string, amount: number) => ({
        product_id: null,
        name,
        pkwiu: null,
        gtu: null,
        unit: 'посл.',
        quantity: 1,
        unit_price: -amount,
        discount_pct: 0,
        vat_rate: vat,
      })
      const currency = String(tpl.currency ?? HOME_CURRENCY)
      if (discount > 0) {
        templateItems.push(line(REF_TEXTS.discountLine(ded.discountPct), discount))
        referralLines.push({ kind: 'discount', codeId: null, amountNet: toNet(discount), currency })
      }
      if (ded.credit && creditAmount > 0) {
        templateItems.push(line(REF_TEXTS.creditLine, creditAmount))
        referralLines.push({
          kind: 'credit',
          codeId: ded.credit.codeId,
          amountNet: Math.min(toNet(creditAmount), ded.credit.balance),
          currency,
        })
      }
    }
  } catch (e) {
    usageNote = [usageNote, `Program polecający: ${(e as Error).message}`].filter(Boolean).join('; ')
  }

  // Kalkulacja, z której powstaje faktura: zapisujemy ją razem z nią (lib/office/billing-spec-core.ts)
  let spec: BillingSpec | null = null
  if (measure) {
    try {
      spec = buildBillingSpec({
        ...(await specBase(s, saleDate, months)),
        ...measure,
        adjustments: templateItems.slice((items ?? []).length).map(i => ({
          name: String(i.name),
          quantity: Number(i.quantity),
          unit: String(i.unit),
          unit_price: Number(i.unit_price),
          vat_rate: String(i.vat_rate),
        })),
      })
    } catch (e) {
      return fail((e as Error).message)
    }
    if (request && request.hash !== specHash(spec))
      return {
        error: 'Od podglądu zmieniły się dane albo cennik. Sprawdź nową kalkulację i utwórz szkic.',
        changed: true,
      }
  }

  // Termin z umowy z kontrahentem (kartoteka kontrahenta → „Opcje dodatkowe”) ma pierwszeństwo przed „X dni” harmonogramu
  const termRule = await paymentRuleForBuyer(s.company_id, {
    nip: tpl.buyer_nip ?? null,
    tax_id: tpl.buyer_tax_id ?? null,
    name: tpl.buyer_name ?? null,
  }).catch(() => null)
  const input: InvoiceInput = {
    ...(tpl as unknown as InvoiceInput),
    company_id: s.company_id,
    kind: 'VAT',
    issue_date: issueDate,
    sale_date: saleDate,
    due_date: termRule ? dueDateByRule(issueDate, termRule) : addDays(issueDate, s.payment_days ?? 14),
    payment_status: 'unpaid',
    paid_amount: 0,
    corrected_invoice_id: null,
    // Kurs waluty z dnia poprzedzającego nową sprzedaż trzeba pobrać ponownie — zostawiamy wzorcowy tylko dla szkicu
    items: templateItems,
  }
  const issueNow = s.auto_issue && tpl.currency === 'UAH'
  const built = buildInvoice(input, issueNow)
  if ('errors' in built) return fail(built.errors.join('; '))
  let invoice: RunInvoice
  if (found) {
    // Szkic bez pozycji albo z ich częścią: nagłówek i pozycje zapisujemy od nowa, razem z sumami
    const { error } = await supabase
      .from('sales_invoices')
      .update(built.row)
      .eq('id', found.id)
      .eq('status', 'draft')
      .select('id')
      .single()
    if (error) return fail(`Nie udało się odtworzyć faktury na termin ${s.next_run}: ${error.message}`)
    invoice = { ...(found as unknown as RunInvoice), ...(built.row as Partial<RunInvoice>) }
  } else {
    const { data, error } = await supabase
      .from('sales_invoices')
      .insert({
        ...built.row,
        status: 'draft',
        recurring_id: s.id,
        recurring_run_date: s.next_run,
        ...(isService
          ? {
              service_client_id: s.buyer_company_id,
              service_months: months,
              ...(separate ? { service_separate: true } : {}),
            }
          : {}),
        created_by: request?.userId ?? 'recurring',
        created_via: 'recurring',
      })
      .select('id, status, number, ksef_status, currency, buyer_email')
      .single()
    if (error?.code === '23505' && /recurring_run/.test(error.message))
      return { error: 'Faktura na ten termin już powstała – odśwież listę' }
    // Faktura ręczna zapisana między sprawdzeniem a zapisem: ten sam jawny konflikt co przy wcześniejszej
    if (isPeriodTaken(error)) {
      const conflict = await schedulePeriodConflict(period, saleDate, name => fillPeriod(name, saleDate)).catch(
        () => null,
      )
      if (!conflict) return fail('Za ten okres powstała przed chwilą inna faktura – odśwież listę i spróbuj ponownie')
      const err = await savePeriod(s, {
        status: 'conflict',
        months: conflict.months,
        details: { invoices: conflict.invoices },
      })
      return err ? fail(`Nie zapisano konfliktu okresu: ${err}`) : { ...(await fail(conflictText(conflict))), conflict }
    }
    if (error || !data) return fail(error?.message ?? 'Nie udało się utworzyć faktury')
    invoice = data as unknown as RunInvoice
  }
  // Kalkulacja przed pozycjami: przerwany przebieg odtworzy pozycje, a kompletna faktura zawsze ma swoją specyfikację
  const itemsErr =
    (spec && (await saveInvoiceSpec(s, invoice.id, spec, request?.userId ?? null))) ??
    (await saveItems(invoice.id, built.items))
  if (itemsErr) {
    if (!found) await supabase.from('sales_invoices').delete().eq('id', invoice.id)
    return fail(itemsErr)
  }
  if (referralLines.length) await recordInvoiceLines(invoice.id, referralLines)
  return finishRun(s, invoice, { resumed: !!found, note: usageNote, months, details })
}

/**
 * Druga połowa przebiegu, gdy faktura ma komplet pozycji: wystawienie, KSeF, e-mail i przesunięcie terminu.
 * extraItems – pozycje jednorazowe, które zostają na następną fakturę (dokończenie wcześniejszego przebiegu).
 */
async function finishRun(
  s: Schedule,
  invoice: RunInvoice,
  o: {
    resumed: boolean
    note: string | null
    months: string[]
    details?: Record<string, unknown>
    extraItems?: ServiceItem[]
  },
): Promise<RunResult> {
  const supabase = createServiceRoleClient()
  const isService = !s.template_invoice_id && !!s.buyer_company_id
  const wasDraft = invoice.status === 'draft'
  const addNote = (text: string) => (note = [note, text].filter(Boolean).join('; '))
  let note = o.note
  if (o.resumed) addNote(`Dokończono przerwane tworzenie faktury z ${s.next_run}`)

  let number = wasDraft ? undefined : (invoice.number ?? undefined)
  if (s.auto_issue && wasDraft) {
    if (invoice.currency === 'UAH') {
      const r = await issueInvoice(invoice.id, 'recurring')
      if ('error' in r) {
        // Okres nie jest rozliczony: termin zostaje, a następny przebieg spróbuje wystawić ten sam szkic
        const error = `Utworzono szkic, nie wystawiono: ${r.error}. Popraw dane albo szkic – program spróbuje ponownie jutro rano, a do tego czasu termin się nie przesunie.`
        await supabase
          .from('recurring_invoices')
          .update({
            last_error: error,
            last_run_at: new Date().toISOString(),
            last_invoice_id: invoice.id,
            updated_at: new Date().toISOString(),
          })
          .eq('id', s.id)
        return { invoiceId: invoice.id, error, notIssued: true }
      }
      number = r.number
    } else addNote('Рахунок в іноземній валюті: створено чернетку, вкажіть курс НБУ і виставте вручну')
  }

  // Po wznowieniu wysyłamy do KSeF tylko fakturę, która jeszcze tam nie poszła
  if (number && s.auto_ksef && (!invoice.ksef_status || invoice.ksef_status === 'not_sent')) {
    try {
      // Wysyłka tylko własnym dostępem: idzie tokenem osoby, która ustawiła fakturę cykliczną
      const [res] = await sendInvoicesToKsef(s.company_id, [invoice.id], {
        actorUserId: typeof s.created_by === 'string' ? s.created_by : null,
      })
      if (res && (res.status === 'rejected' || res.status === 'error')) addNote(`KSeF: ${res.message ?? res.status}`)
    } catch (e) {
      addNote(`KSeF: ${(e as Error).message}`)
    }
  }

  // Faktura wystawiona przed przerwą: nie wiemy, czy e-mail już poszedł, więc nie wysyłamy drugi raz
  if (!wasDraft && number && s.auto_email) addNote('e-mail do nabywcy wyślij ręcznie, jeśli nie dotarł')
  if (wasDraft && number && s.auto_email && invoice.buyer_email && emailConfigured()) {
    const { data: inv } = await readLogged(supabase.from('sales_invoices').select('*').eq('id', invoice.id).single())
    const t = await companyTemplates(s.company_id)
    const token = await ensureShareToken(invoice.id, s.company_id)
    const link = `${appBaseUrl()}/f/${token}`
    const vars = await templateVars(inv, link)
    const r = await sendInvoiceMessage({
      invoice: inv,
      kind: 'invoice',
      to: String(invoice.buyer_email)
        .split(/[\s,;]+/)
        .filter(Boolean),
      cc: t.copyToSelf && t.sellerEmail ? [t.sellerEmail] : [],
      subject: renderTemplate(t.invoice.subject, vars),
      body: withPaymentLine(renderTemplate(t.invoice.body, vars), vars),
      link,
      replyTo: t.replyTo,
      userId: 'recurring',
    })
    if (!r.ok) addNote(`E-mail: ${r.error}`)
  }

  // Pozycje jednorazowe trafiły na tę fakturę: zostają tylko dopisane w międzyczasie
  let extraPatch: Record<string, unknown> = {}
  const consumed = isService ? (s.extra_items ?? []).length : 0
  if (consumed) {
    const { data: cur, error: curErr } = await supabase
      .from('recurring_invoices')
      .select('extra_items')
      .eq('id', s.id)
      .maybeSingle()
    // Błąd odczytu: nie nadpisujemy pozycji jednorazowych pustą listą (zniknęłyby dopisane w międzyczasie – A-10)
    if (!curErr) {
      const now = Array.isArray(cur?.extra_items) ? (cur!.extra_items as ServiceItem[]) : []
      extraPatch = { extra_items: [...(o.extraItems ?? []), ...now.slice(consumed)] }
    } else addNote(`Pozycje jednorazowe nie zostały zdjęte z harmonogramu: ${curErr.message}`)
  }

  if (isService) {
    const err = await savePeriod(s, {
      status: 'invoiced',
      months: o.months,
      invoice_id: invoice.id,
      ...(o.details ? { details: o.details } : {}),
    })
    // Faktura ma własne powiązanie z okresem, więc brak wpisu w historii okresów nie może jej zatrzymać
    if (err) console.error('[faktury cykliczne] historia okresów:', err)
  }
  const moveErr = await moveSchedule(s, Number(s.generated_count ?? 0) + 1, {
    last_invoice_id: invoice.id,
    last_error: note,
    ...extraPatch,
  })
  return { invoiceId: invoice.id, number, error: moveErr ?? note ?? undefined }
}

/** Cron: wszystkie harmonogramy z terminem do dziś (najwyżej 3 zaległe faktury na harmonogram na przebieg). */
export async function runRecurringInvoices(deadline: number, today = todayInCountry()) {
  const supabase = createServiceRoleClient()
  const out = { schedules: 0, created: 0, errors: 0 }
  // Bez limitu: harmonogramy firm demo i z wyłączonym modułem czekają ze starym terminem i zajmowałyby całą pulę
  const { data, error } = await allRows(
    supabase.from('recurring_invoices').select('*').eq('active', true).lte('next_run', today).order('next_run'),
  )
  // Błąd odczytu to nie „0 harmonogramów”: cron ma się zakończyć błędem i trafić do alertów
  if (error) throw new Error(`Faktury cykliczne: nie udało się odczytać harmonogramów: ${error.message}`)
  // Firmy z wyłączonymi fakturami cyklicznymi: harmonogramy czekają, aż moduł zostanie włączony
  const companyIds = [...new Set((data ?? []).map(r => r.company_id as string))]
  const paused = new Set<string>()
  // Firmy demo: harmonogramy są tylko do pokazania, nic nie wystawiamy ani nie wysyłamy
  const demo = new Set<string>()
  for (const part of chunks(companyIds)) {
    for (const id of await companiesWithModuleDisabled(part, 'recurring')) paused.add(id)
    for (const id of await demoCompanySet(part)) demo.add(id)
  }
  // Harmonogramy z błędem na końcu: nie zabierają czasu tym, które działają
  const rows = [...data].sort((a, b) => Number(!!a.last_error) - Number(!!b.last_error))
  for (const row of rows) {
    if (paused.has(row.company_id as string) || demo.has(row.company_id as string)) continue
    let s = row as Schedule
    out.schedules++
    // Okresy bez opłaty nie liczą się do limitu faktur, żeby zaległe miesiące nadrobić w jednym przebiegu
    for (let made = 0, i = 0; made < 3 && i < 24 && s.next_run <= today && Date.now() < deadline; i++) {
      let r: Awaited<ReturnType<typeof generateFromSchedule>>
      try {
        r = await generateFromSchedule(s, undefined, today)
      } catch (e) {
        // Wyjątek przy jednym harmonogramie nie zatrzymuje faktur pozostałych firm (audyt PERF-12)
        const message = safeErrorText(e)
        console.error('[faktury cykliczne] harmonogram', s.id, (e as Error).message)
        await supabase
          .from('recurring_invoices')
          .update({ last_error: message, last_run_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq('id', s.id)
        out.errors++
        break
      }
      if (r.error) out.errors++
      if (r.notIssued || (!r.invoiceId && !r.skipped)) break
      if (r.invoiceId) {
        out.created++
        made++
      }
      const { data: fresh } = await readLogged(supabase.from('recurring_invoices').select('*').eq('id', s.id).single())
      if (!fresh?.active || fresh.next_run === s.next_run) break
      s = fresh as Schedule
    }
    if (Date.now() > deadline) break
  }
  return out
}
