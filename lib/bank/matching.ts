import { taxIdsInText } from '@/lib/country/ua/ids'
import { readChecked } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks, fetchAllByKey } from '@/lib/supabase/fetch-all'
import {
  paymentSummary,
  TARGET_COLUMNS,
  targetDue,
  toTarget,
  type InvoiceSource,
  type PaymentTarget,
} from '@/lib/invoicing/payments'
import { cleanNip } from '@/lib/invoicing/validators'
import { compact, containsToken, ksefInTitle, words } from './text'
import { autoApplyAfterPayment, contractsForProjects } from '@/lib/invoicing/contracts'
import { expectedDeductions, sumLines } from '@/lib/invoicing/contract-terms'
import { round2 } from '@/lib/utils'

export { compact, containsToken, round2, words }

/**
 * Dopasowanie wpływów z wyciągu do nieopłaconych faktur sprzedaży.
 * Wpłaty trafiają do sales_invoice_payments (source 'bank_file'), a status faktury liczy recalcPayments().
 */

export interface BankTx {
  id: string
  company_id: string
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  counterparty_account: string | null
  title: string | null
  status: 'new' | 'matched' | 'ignored'
  matched_amount: number
}

export interface Candidate {
  source: InvoiceSource
  id: string
  number: string | null
  buyer_name: string | null
  issue_date: string | null
  due_date: string | null
  currency: string
  gross: number
  remaining: number
  remainingNow: number
  score: number
  reasons: string[]
  /** kwota, jaką proponujemy zaksięgować na tę fakturę */
  amount: number
  /** wydatek jako zwrot dla klienta: remaining to kwota, którą można zwrócić */
  refund?: boolean
}

type Rows = { data: Record<string, unknown>[] | null; error: { message: string; code?: string } | null }
/** Zapytanie z kolumnami z TARGET_COLUMNS (tekst) jako zwykłe wiersze */
const rows = (q: PromiseLike<unknown>) => q as PromiseLike<Rows>

/** Nieopłacone (lub częściowo opłacone) faktury sprzedaży firmy: z aplikacji i pobrane z KSeF. */
export async function openInvoices(companyId: string): Promise<PaymentTarget[]> {
  const supabase = createServiceRoleClient()
  // Wszystkie strony (max-rows 1000) i błąd odczytu = wyjątek, nie „brak otwartych faktur” (audyt A-09, A-10)
  const [app, ksef] = await Promise.all([
    fetchAllByKey<Record<string, unknown>>((after, size) => {
      const q = supabase
        .from('sales_invoices')
        .select(TARGET_COLUMNS.app)
        .eq('company_id', companyId)
        .eq('status', 'issued')
        .neq('kind', 'PRO')
        .in('payment_status', ['unpaid', 'partial'])
        .gt('gross_total', 0)
        .order('id')
        .limit(size)
      return rows(after ? q.gt('id', after) : q)
    }, 'id'),
    // Strony po kluczu: indeks ksef_imported_invoices_open_idx (migracja 539)
    fetchAllByKey<Record<string, unknown>>((after, size) => {
      const q = supabase
        .from('ksef_imported_invoices')
        .select(TARGET_COLUMNS.ksef)
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .in('payment_status', ['unpaid', 'partial'])
        .gt('gross_amount', 0)
        .order('id')
        .limit(size)
      return rows(after ? q.gt('id', after) : q)
    }, 'id'),
  ])
  // Faktury pobrane z KSeF, które są też w aplikacji (ten sam numer), pomijamy
  const appRows = app.map(r => toTarget('app', r))
  const appNumbers = new Set(appRows.map(r => compact(r.number)))
  const ksefRows = ksef.map(r => toTarget('ksef', r)).filter(r => !appNumbers.has(compact(r.number)))
  const all = [...appRows, ...ksefRows]
  await attachContractDeductions(all)
  return all
}

/**
 * Faktury w projektach z zatwierdzoną umową: dopisuje sumę potrąceń wg umowy,
 * żeby przelew „brutto minus kaucje i koszty budowy” rozpoznać jako pełną zapłatę.
 */
async function attachContractDeductions(invoices: PaymentTarget[]) {
  try {
    const projectIds = [...new Set(invoices.map(i => i.project_id).filter(Boolean) as string[])]
    if (!projectIds.length) return
    const contracts = await contractsForProjects(projectIds)
    if (!contracts.size) return
    const supabase = createServiceRoleClient()
    const { data: projects } = await readChecked(supabase.from('projects').select('id, end_date').in('id', projectIds))
    const endDate = new Map((projects ?? []).map(p => [p.id as string, p.end_date as string | null]))
    for (const inv of invoices) {
      const c = inv.project_id ? contracts.get(inv.project_id) : undefined
      if (!c || c.status !== 'confirmed' || inv.paid_amount > 0.005) continue
      const total = sumLines(
        expectedDeductions(c, { gross: inv.gross, net: inv.net ?? null }, endDate.get(inv.project_id!) ?? null),
      )
      if (total > 0) inv.expected_deductions = total
    }
  } catch {
    // brak tabeli umów (migracja 027) — dopasowanie działa jak dotąd
  }
}

const KSEF_HIT = 'numer KSeF w tytule'

/** Kwoty faktury liczone raz dla wszystkich operacji; po zmianie wpłat, korekt albo kaucji liczone od nowa. */
const summaries = new WeakMap<PaymentTarget, { of: string; summary: ReturnType<typeof paymentSummary> }>()
function summaryOf(inv: PaymentTarget) {
  const of = `${inv.gross}|${inv.paid_amount}|${inv.retention_amount}|${inv.corrections ?? ''}`
  const known = summaries.get(inv)
  if (known?.of === of) return known.summary
  const summary = paymentSummary(inv)
  summaries.set(inv, { of, summary })
  return summary
}

/** Ranking faktur dla jednej wpłaty. */
export function rankCandidates(
  tx: Pick<BankTx, 'amount' | 'currency' | 'title' | 'counterparty_name' | 'matched_amount'>,
  invoices: PaymentTarget[],
): Candidate[] {
  const amount = round2(tx.amount - (tx.matched_amount ?? 0))
  if (amount <= 0) return []
  const title = compact(tx.title)
  const nipInTitle = new Set(taxIdsInText(`${tx.title ?? ''} ${tx.counterparty_name ?? ''}`))
  const payer = words(`${tx.counterparty_name ?? ''} ${tx.title ?? ''}`)
  const out: Candidate[] = []
  for (const inv of invoices) {
    if ((inv.currency || 'UAH') !== (tx.currency || 'UAH')) continue
    const s = summaryOf(inv)
    if (s.remaining <= 0) continue
    let score = 0
    const reasons: string[] = []
    const num = compact(inv.number)
    const byKsef = ksefInTitle(tx.title, inv.ksef_number)
    if (byKsef === 'this') {
      score += 80
      reasons.push(KSEF_HIT)
    } else if (num.length >= 3 && containsToken(title, num)) {
      score += 60
      reasons.push('numer faktury w tytule')
    } else if (num.length >= 5) {
      // numer bez zer wiodących i bez roku (np. „FV 12/11” zamiast „FV/12/11/2026”)
      const short = compact((inv.number ?? '').replace(/\/?(20\d{2})$/, ''))
      if (short.length >= 4 && containsToken(title, short)) {
        score += 40
        reasons.push('numer faktury (skrócony) w tytule')
      }
    }
    const exactNow = Math.abs(amount - s.remainingNow) < 0.01
    const exactAll = Math.abs(amount - s.remaining) < 0.01
    const exactContract =
      !!inv.expected_deductions && Math.abs(amount - round2(s.remaining - inv.expected_deductions)) <= 1
    if (exactContract && !exactNow && !exactAll) {
      score += 30
      reasons.push('kwota po potrąceniach z umowy')
    } else if (exactNow || exactAll) {
      score += 30
      reasons.push(exactNow && s.retention > 0 && !exactAll ? 'kwota bez kaucji' : 'kwota zgodna')
    } else if (amount < s.remaining) {
      score += 5
      reasons.push('wpłata częściowa')
    } else if (score > 0) {
      // nadpłata albo jeden przelew za kilka faktur — numer w tytule wystarcza
      reasons.push('wpłata większa niż faktura')
    } else continue
    if (inv.buyer_nip && nipInTitle.has(cleanNip(inv.buyer_nip))) {
      score += 25
      reasons.push('NIP nabywcy')
    }
    if (byKsef === 'other' && !reasons.some(r => r.startsWith('numer'))) {
      score -= 30
      reasons.push('w tytule numer KSeF innej faktury')
    }
    const buyerWords = words(inv.buyer_name)
    const common = [...buyerWords].filter(w => payer.has(w)).length
    if (buyerWords.size && common) {
      score += Math.min(20, Math.round((common / buyerWords.size) * 20))
      reasons.push('nazwa płatnika')
    }
    out.push({
      source: inv.source,
      id: inv.id,
      number: inv.number,
      buyer_name: inv.buyer_name,
      issue_date: inv.issue_date,
      due_date: inv.due_date,
      currency: inv.currency,
      gross: s.gross,
      remaining: s.remaining,
      remainingNow: s.remainingNow,
      score,
      reasons,
      amount: round2(Math.min(amount, s.remaining)),
    })
  }
  return out.sort((a, b) => b.score - a.score || (a.due_date ?? '').localeCompare(b.due_date ?? '')).slice(0, 8)
}

/**
 * Automatyczny wybór: jeden pewny kandydat (numer + kwota, albo kwota + nazwa/NIP bez konkurencji),
 * albo kilka faktur, których numery są w tytule, a suma pozostałych kwot równa się wpłacie.
 */
export function autoPick(
  tx: Pick<BankTx, 'amount' | 'currency' | 'title' | 'counterparty_name' | 'matched_amount'>,
  invoices: PaymentTarget[],
): { source: InvoiceSource; id: string; amount: number }[] | null {
  const amount = round2(tx.amount - (tx.matched_amount ?? 0))
  const c = rankCandidates(tx, invoices)
  if (!c.length) return null
  const [best, second] = c
  const numberHit = (x: Candidate) => x.reasons.some(r => r.startsWith('numer'))
  // Pełny numer faktury w tytule i kwota co do grosza: jedyna taka faktura łączy się od razu
  const title = compact(tx.title)
  const sure = c.filter(
    x =>
      (x.reasons.includes(KSEF_HIT) ||
        (compact(x.number).length >= 5 && /\d/.test(compact(x.number)) && containsToken(title, compact(x.number)))) &&
      x.reasons.includes('kwota zgodna'),
  )
  if (sure.length === 1) return [{ source: sure[0].source, id: sure[0].id, amount: sure[0].amount }]
  const amountHit = (x: Candidate) =>
    x.reasons.includes('kwota zgodna') ||
    x.reasons.includes('kwota bez kaucji') ||
    x.reasons.includes('kwota po potrąceniach z umowy')
  if (numberHit(best) && (amountHit(best) || best.amount === amount) && (!second || second.score < best.score)) {
    return [{ source: best.source, id: best.id, amount: best.amount }]
  }
  if (best.reasons.includes('w tytule numer KSeF innej faktury')) return null
  if (amountHit(best) && best.score >= 50 && (!second || second.score <= best.score - 20)) {
    return [{ source: best.source, id: best.id, amount: best.amount }]
  }
  // Kilka faktur w jednym przelewie
  const byNumber = c.filter(numberHit)
  if (byNumber.length > 1) {
    const sum = round2(byNumber.reduce((s, x) => s + x.remaining, 0))
    if (Math.abs(sum - amount) < 0.01) return byNumber.map(x => ({ source: x.source, id: x.id, amount: x.remaining }))
  }
  return null
}

/** Faktura sprzedaży, za którą klient zapłacił: możliwy cel zwrotu. */
export type RefundTarget = PaymentTarget & { correction_numbers?: string[] }

/** Zapłacone faktury z korektą na minus oraz ostatnie zapłacone (zwrot bez korekty rozpoznaje numer w tytule). */
export async function refundTargets(companyId: string): Promise<RefundTarget[]> {
  const supabase = createServiceRoleClient()
  const read = async (source: 'app' | 'ksef', corrected: boolean) => {
    const base = supabase
      .from(source === 'app' ? 'sales_invoices' : 'ksef_imported_invoices')
      .select(TARGET_COLUMNS[source])
      .eq('company_id', companyId)
      .in('payment_status', ['paid', 'partial'])
      .gt('paid_amount', 0)
    const own = source === 'app' ? base.eq('status', 'issued').neq('kind', 'PRO') : base.eq('subject_type', 'Subject1')
    const { data, error } = await rows(
      (corrected ? own.lt('corrections_total', 0) : own).order('issue_date', { ascending: false }).limit(1000),
    )
    if (error) throw new Error(error.message)
    return (data ?? []).map(r => toTarget(source, r))
  }
  const found = (
    await Promise.all([read('app', true), read('ksef', true), read('app', false), read('ksef', false)])
  ).flat()
  const byId = new Map(found.map(t => [`${t.source}:${t.id}`, t as RefundTarget]))
  const appNumbers = new Set([...byId.values()].filter(t => t.source === 'app').map(t => compact(t.number)))
  const list = [...byId.values()].filter(t => t.source === 'app' || !appNumbers.has(compact(t.number)))
  // Klient i księgowa wpisują w tytule zwrotu zwykle numer korekty, nie faktury
  const corrected = list.filter(t => (t.corrections ?? 0) < 0)
  for (const [column, key] of [
    ['corrected_invoice_id', 'id'],
    ['corrected_ksef_number', 'ksef_number'],
  ] as const) {
    const keys = corrected.map(t => t[key]).filter((k): k is string => !!k)
    for (const part of chunks(keys, 100)) {
      const { data, error } = await rows(
        supabase
          .from('sales_invoices')
          .select('number, corrected_invoice_id, corrected_ksef_number')
          .eq('company_id', companyId)
          .eq('status', 'issued')
          .lt('gross_total', 0)
          .in(column, part)
          .limit(1000),
      )
      if (error) throw new Error(error.message)
      for (const k of data ?? [])
        for (const t of corrected)
          if (t[key] === k[column] && k.number)
            t.correction_numbers = [...new Set([...(t.correction_numbers ?? []), String(k.number)])]
    }
  }
  return list
}

/** Ranking faktur, za które wydatek może być zwrotem dla klienta. */
export function rankRefunds(
  tx: Pick<BankTx, 'amount' | 'currency' | 'title' | 'counterparty_name' | 'matched_amount'>,
  invoices: RefundTarget[],
): Candidate[] {
  const amount = round2(-tx.amount - (tx.matched_amount ?? 0))
  if (amount <= 0) return []
  const title = compact(tx.title)
  const payee = words(`${tx.counterparty_name ?? ''} ${tx.title ?? ''}`)
  const hit = (n: string | null | undefined) => compact(n).length >= 3 && containsToken(title, compact(n))
  const out: Candidate[] = []
  for (const inv of invoices) {
    if ((inv.currency || 'UAH') !== (tx.currency || 'UAH')) continue
    const paid = round2(inv.paid_amount)
    const over = round2(paid - Math.max(0, targetDue(inv)))
    const byNumber = hit(inv.number) || (inv.correction_numbers ?? []).some(hit)
    // Bez numeru w tytule tylko faktury, za które klient naprawdę zapłacił za dużo
    if (!byNumber && over <= 0.005) continue
    const limit = over > 0.005 ? over : paid
    if (amount > limit + 0.005 && !byNumber) continue
    let score = byNumber ? 60 : 0
    const reasons = ['zwrot dla klienta']
    if (byNumber) reasons.push('numer faktury lub korekty w tytule')
    if (Math.abs(amount - limit) < 0.01) {
      score += 30
      reasons.push(over > 0.005 ? 'kwota równa nadpłacie' : 'kwota równa wpłacie')
    }
    const buyer = words(inv.buyer_name)
    const common = [...buyer].filter(w => payee.has(w)).length
    if (buyer.size && common) {
      score += Math.min(20, Math.round((common / buyer.size) * 20))
      reasons.push('nazwa klienta')
    } else if (!byNumber) continue
    out.push({
      source: inv.source,
      id: inv.id,
      number: inv.number,
      buyer_name: inv.buyer_name,
      issue_date: inv.issue_date,
      due_date: inv.due_date,
      currency: inv.currency,
      gross: round2(inv.gross),
      remaining: limit,
      remainingNow: limit,
      score,
      reasons,
      amount: round2(Math.min(amount, limit)),
      refund: true,
    })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 5)
}

/** Kwota nie zgadza się z fakturą (nadpłata, zwrot ponad nadpłatę): zapis dopiero po potwierdzeniu przez osobę. */
export class NeedsConfirmError extends Error {}

const matchError = (e: { message: string; code?: string }) =>
  e.code === 'MSK01' ? new NeedsConfirmError(e.message) : new Error(e.message)

const txNote = (tx: BankTx) => [tx.counterparty_name, tx.title].filter(Boolean).join(' · ').slice(0, 500) || null

/** Wydatek jako zwrot dla klienta: wpłata na minus przy fakturze sprzedaży (migracja 497). */
export async function applyRefund(
  tx: BankTx,
  parts: { source: InvoiceSource; id: string; amount: number }[],
  userId: string | null,
  confirmed = false,
) {
  const { data, error } = await createServiceRoleClient().rpc('misk_bank_refund_sales', {
    p_tx: tx.id,
    p_company: tx.company_id,
    p_expected: round2(tx.matched_amount),
    p_parts: parts.map(p => ({ source: p.source, id: p.id, amount: round2(p.amount) })),
    p_note: txNote(tx),
    p_user: userId,
    p_confirm: confirmed,
  })
  if (error) throw matchError(error)
  return Number(data)
}

/** Księguje wpłatę z wyciągu na faktury i przelicza ich statusy. Bez `confirmed` baza odmawia nadpłaty. */
export async function applyMatch(
  tx: BankTx,
  parts: { source: InvoiceSource; id: string; amount: number }[],
  userId: string | null,
  confirmed = false,
) {
  const free = round2(tx.amount - tx.matched_amount)
  const total = round2(parts.reduce((s, p) => s + p.amount, 0))
  if (total <= 0) throw new Error('Kwota dopasowania musi być większa od zera')
  if (total > free + 0.005) throw new Error(`Do rozliczenia zostało ${free.toFixed(2)} ${tx.currency}`)
  // Zajęcie kwoty operacji, wpłaty i statusy faktur w jednej transakcji bazy (migracja 482): przerwanie w połowie
  // niczego nie zapisuje, a drugie równoległe dopasowanie dostaje odmowę.
  const { data, error } = await createServiceRoleClient().rpc('misk_bank_match_sales', {
    p_tx: tx.id,
    p_company: tx.company_id,
    p_expected: round2(tx.matched_amount),
    p_parts: parts.map(p => ({ source: p.source, id: p.id, amount: round2(p.amount) })),
    p_note: txNote(tx),
    p_user: userId,
    p_confirm: confirmed,
  })
  if (error) throw matchError(error)
  // Niedopłata zgodna z umową (kaucje + koszty budowy) rozpisuje się sama
  for (const p of parts) await autoApplyAfterPayment({ source: p.source, id: p.id }, userId)
  return Number(data)
}

/** Cofa dopasowanie w jednej transakcji: usuwa wpłaty (sprzedaż) i zapłaty faktur zakupowych utworzone z tej operacji. */
export async function undoMatch(tx: BankTx) {
  const { error } = await createServiceRoleClient().rpc('misk_bank_unmatch', {
    p_tx: tx.id,
    p_company: tx.company_id,
    p_block: true,
  })
  if (error) throw new Error(error.message)
}

/**
 * Znaczek „dopasowane automatycznie” (bank_transactions.auto_matched_at, migracja PL 234).
 * Bez migracji nic się nie dzieje – dopasowanie działa jak dotąd, tylko bez znaczka.
 */
export async function markAutoMatched(ids: string[]) {
  if (!ids.length) return
  const supabase = createServiceRoleClient()
  for (let i = 0; i < ids.length; i += 300) {
    const { error } = await supabase
      .from('bank_transactions')
      .update({ auto_matched_at: new Date().toISOString() })
      .in('id', ids.slice(i, i + 300))
    if (error) return
  }
}
