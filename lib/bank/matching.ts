import { createServiceRoleClient } from '@/lib/supabase/server'
import { paymentSummary, recalcPayments, refColumn, TARGET_COLUMNS, toTarget, type InvoiceSource, type PaymentTarget } from '@/lib/invoicing/payments'
import { cleanNip } from '@/lib/invoicing/validators'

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
}

const round2 = (n: number) => Math.round(n * 100) / 100
const compact = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const words = (s: string | null | undefined) =>
  new Set(
    (s ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ł/g, 'l')
      .split(/[^a-z0-9]+/)
      .filter(w => w.length > 2 && !['sp', 'z', 'o', 'oo', 'spolka', 'sa', 'sc', 'ul', 'firma', 'pphu', 'phu', 'fhu', 'jawna', 'komandytowa'].includes(w)),
  )

/** Ciąg w tytule, nie sklejony z dalszymi/wcześniejszymi cyframi (FV1 ≠ FV12). */
function containsToken(hay: string, needle: string) {
  let i = hay.indexOf(needle)
  while (i >= 0) {
    const before = hay[i - 1] ?? ''
    const after = hay[i + needle.length] ?? ''
    if (!(/\d/.test(after) && /\d$/.test(needle)) && !(/\d/.test(before) && /^\d/.test(needle))) return true
    i = hay.indexOf(needle, i + 1)
  }
  return false
}

/** Nieopłacone (lub częściowo opłacone) faktury sprzedaży firmy: z aplikacji i pobrane z KSeF. */
export async function openInvoices(companyId: string): Promise<PaymentTarget[]> {
  const supabase = createServiceRoleClient()
  const [app, ksef] = await Promise.all([
    supabase
      .from('sales_invoices')
      .select(TARGET_COLUMNS.app)
      .eq('company_id', companyId)
      .eq('status', 'issued')
      .neq('kind', 'PRO')
      .in('payment_status', ['unpaid', 'partial'])
      .gt('gross_total', 0)
      .limit(2000),
    supabase
      .from('ksef_imported_invoices')
      .select(TARGET_COLUMNS.ksef)
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject1')
      .in('payment_status', ['unpaid', 'partial'])
      .gt('gross_amount', 0)
      .limit(2000),
  ])
  // Faktury pobrane z KSeF, które są też w aplikacji (ten sam numer), pomijamy
  const appRows = (app.data ?? []).map(r => toTarget('app', r))
  const appNumbers = new Set(appRows.map(r => compact(r.number)))
  const ksefRows = (ksef.data ?? []).map(r => toTarget('ksef', r)).filter(r => !appNumbers.has(compact(r.number)))
  return [...appRows, ...ksefRows]
}

/** Ranking faktur dla jednej wpłaty. */
export function rankCandidates(tx: Pick<BankTx, 'amount' | 'currency' | 'title' | 'counterparty_name' | 'matched_amount'>, invoices: PaymentTarget[]): Candidate[] {
  const amount = round2(tx.amount - (tx.matched_amount ?? 0))
  if (amount <= 0) return []
  const title = compact(tx.title)
  const nipInTitle = new Set((`${tx.title ?? ''} ${tx.counterparty_name ?? ''}`.match(/\d[\d -]{8,12}\d/g) ?? []).map(cleanNip).filter(n => n.length === 10))
  const payer = words(`${tx.counterparty_name ?? ''} ${tx.title ?? ''}`)
  const out: Candidate[] = []
  for (const inv of invoices) {
    if ((inv.currency || 'PLN') !== (tx.currency || 'PLN')) continue
    const s = paymentSummary(inv)
    if (s.remaining <= 0) continue
    let score = 0
    const reasons: string[] = []
    const num = compact(inv.number)
    if (num.length >= 3 && containsToken(title, num)) {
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
    if (exactNow || exactAll) {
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
export function autoPick(tx: Pick<BankTx, 'amount' | 'currency' | 'title' | 'counterparty_name' | 'matched_amount'>, invoices: PaymentTarget[]): { source: InvoiceSource; id: string; amount: number }[] | null {
  const amount = round2(tx.amount - (tx.matched_amount ?? 0))
  const c = rankCandidates(tx, invoices)
  if (!c.length) return null
  const [best, second] = c
  const numberHit = (x: Candidate) => x.reasons.some(r => r.startsWith('numer'))
  const amountHit = (x: Candidate) => x.reasons.includes('kwota zgodna') || x.reasons.includes('kwota bez kaucji')
  if (numberHit(best) && (amountHit(best) || best.amount === amount) && (!second || second.score < best.score)) {
    return [{ source: best.source, id: best.id, amount: best.amount }]
  }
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

/** Księguje wpłatę z wyciągu na faktury i przelicza ich statusy. */
export async function applyMatch(tx: BankTx, parts: { source: InvoiceSource; id: string; amount: number }[], userId: string | null) {
  const supabase = createServiceRoleClient()
  const free = round2(tx.amount - tx.matched_amount)
  const total = round2(parts.reduce((s, p) => s + p.amount, 0))
  if (total <= 0) throw new Error('Kwota dopasowania musi być większa od zera')
  if (total > free + 0.005) throw new Error(`Do rozliczenia zostało ${free.toFixed(2)} ${tx.currency}`)
  const rows = parts.map(p => ({
    company_id: tx.company_id,
    [refColumn(p.source)]: p.id,
    amount: round2(p.amount),
    payment_date: tx.booking_date,
    method: 'transfer',
    kind: 'payment',
    source: 'bank_file',
    bank_transaction_id: tx.id,
    note: [tx.counterparty_name, tx.title].filter(Boolean).join(' · ').slice(0, 500) || null,
    created_by: userId,
  }))
  const { error } = await supabase.from('sales_invoice_payments').insert(rows)
  if (error) throw new Error(error.message)
  for (const p of parts) await recalcPayments({ source: p.source, id: p.id })
  const matched = round2(tx.matched_amount + total)
  await supabase.from('bank_transactions').update({ matched_amount: matched, status: 'matched' }).eq('id', tx.id)
  return matched
}

/** Cofa dopasowanie: usuwa wpłaty utworzone z tej operacji. */
export async function undoMatch(tx: BankTx) {
  const supabase = createServiceRoleClient()
  const { data: pays } = await supabase.from('sales_invoice_payments').select('id, invoice_id, ksef_invoice_id').eq('bank_transaction_id', tx.id)
  await supabase.from('sales_invoice_payments').delete().eq('bank_transaction_id', tx.id)
  for (const p of pays ?? []) {
    await recalcPayments(p.invoice_id ? { source: 'app', id: p.invoice_id } : { source: 'ksef', id: p.ksef_invoice_id as string })
  }
  await supabase.from('bank_transactions').update({ matched_amount: 0, status: 'new' }).eq('id', tx.id)
}
