import { createServiceRoleClient } from '@/lib/supabase/server'
import { cleanNip } from '@/lib/invoicing/validators'
import { getNbuRate } from '@/lib/invoicing/nbu'
import { round2 } from '@/lib/utils'
import { fxValuation, type FxOpenItem, type FxRate, type FxValuationRow } from './fx-valuation'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const foreign = (c: unknown) => !!c && String(c).toUpperCase() !== 'UAH'

/**
 * Nierozliczone na 31.12 faktury w walutach obcych (sprzedaż z programu i z KSeF, zakupy z KSeF)
 * i ich wycena po kursie średnim NBP z dnia bilansowego.
 */
export async function loadFxValuation(
  companyId: string,
  year: number,
): Promise<{ rows: FxValuationRow[]; rates: Record<string, FxRate>; warnings: string[] }> {
  const supabase = createServiceRoleClient()
  const end = `${year}-12-31`
  const warnings: string[] = []
  const [salesRes, ksefRes] = await Promise.all([
    allRows(
      supabase
        .from('sales_invoices')
        .select(
          'id, kind, number, issue_date, currency, exchange_rate, net_total, vat_total, vat_total_pln, gross_total, buyer_nip, buyer_name, ksef_number, payment_status, paid_amount, paid_at',
        )
        .eq('company_id', companyId)
        .eq('status', 'issued')
        .neq('kind', 'PRO')
        .neq('currency', 'UAH')
        .lte('issue_date', end),
    ),
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select(
          'id, subject_type, invoice_number, ksef_number, issue_date, currency, exchange_rate, gross_amount, net_pln, vat_pln, seller_nip, seller_name, buyer_nip, buyer_name, payment_status, paid_amount, paid_at',
        )
        .eq('company_id', companyId)
        .neq('currency', 'UAH')
        // Odrzuconych („To nie moja faktura”) i ukrytych faktur nie ma w księgach
        .not('review_status', 'in', '(hidden,rejected)')
        .lte('issue_date', end),
    ),
  ])
  // Nieudany odczyt to nie „brak faktur”: wycena byłaby zaniżona i trafiłaby do ksiąg
  const readError = salesRes.error ?? ksefRes.error
  if (readError) throw new Error(readError.message)
  const sales = salesRes.data
  // Faktura wystawiona w aplikacji wraca z KSeF jako pobrana, bez swoich wpłat – liczy się raz (jak w dekretach, auto.ts)
  const own = new Set((sales ?? []).map(s => s.ksef_number).filter(Boolean))
  const ksef = (ksefRes.data ?? []).filter(k => !(k.subject_type === 'Subject1' && own.has(k.ksef_number)))
  const saleIds = (sales ?? []).map(s => s.id as string)
  const ksefIds = (ksef ?? []).map(k => k.id as string)
  const paid = await Promise.all([
    saleIds.length
      ? rowsIn(saleIds, part =>
          supabase
            .from('sales_invoice_payments')
            .select('invoice_id, amount, payment_date')
            .in('invoice_id', part)
            .lte('payment_date', end),
        )
      : Promise.resolve({ data: [] as Record<string, unknown>[], error: null }),
    ksefIds.length
      ? rowsIn(ksefIds, part =>
          supabase
            .from('sales_invoice_payments')
            .select('ksef_invoice_id, amount, payment_date')
            .in('ksef_invoice_id', part)
            .lte('payment_date', end),
        )
      : Promise.resolve({ data: [] as Record<string, unknown>[], error: null }),
    ksefIds.length
      ? rowsIn(ksefIds, part =>
          supabase
            .from('purchase_invoice_payments')
            .select('ksef_invoice_id, amount, payment_date')
            .in('ksef_invoice_id', part)
            .lte('payment_date', end),
        )
      : Promise.resolve({ data: [] as Record<string, unknown>[], error: null }),
  ])
  // Bez zapłat każda faktura wyglądałaby na otwartą
  for (const r of paid) if (r.error) throw new Error(r.error.message)
  const paidBy = new Map<string, number>()
  const has = new Set<string>()
  for (const p of paid.flatMap(r => (r.data ?? []) as Record<string, unknown>[])) {
    const id = String(p.invoice_id ?? p.ksef_invoice_id)
    has.add(id)
    paidBy.set(id, num(paidBy.get(id)) + num(p.amount))
  }

  // Zapłaty z wyciągu; bez nich – oznaczenie „zapłacona” z datą do 31.12
  const paidOf = (r: Record<string, unknown>, gross: number) =>
    !has.has(String(r.id)) && r.paid_at && String(r.paid_at).slice(0, 10) <= end
      ? r.payment_status === 'paid'
        ? gross
        : num(r.paid_amount)
      : num(paidBy.get(String(r.id)))

  const items: (FxOpenItem & { credit: boolean })[] = []
  for (const s of (sales ?? []) as Record<string, unknown>[]) {
    if (!foreign(s.currency)) continue
    const gross = num(s.gross_total)
    const rate = num(s.exchange_rate)
    if (!rate) {
      warnings.push(`Faktura ${s.number} (${s.currency}) nie ma kursu – pominięta.`)
      continue
    }
    // w księgach: netto po kursie z faktury + VAT w złotych (jak w dekrecie sprzedaży)
    const bookGross = round2(num(s.net_total) * rate + num(s.vat_total_pln ?? num(s.vat_total) * rate))
    items.push({
      credit: gross < 0,
      kind: 'receivable',
      doc: String(s.number ?? ''),
      date: String(s.issue_date),
      nip: cleanNip(String(s.buyer_nip ?? '')) || null,
      name: (s.buyer_name as string) ?? null,
      currency: String(s.currency).toUpperCase(),
      remaining: round2(gross - paidOf(s, gross)),
      bookRate: gross ? bookGross / gross : rate,
    })
  }
  for (const k of (ksef ?? []) as Record<string, unknown>[]) {
    if (!foreign(k.currency)) continue
    const sale = k.subject_type === 'Subject1'
    const gross = num(k.gross_amount)
    const bookGross = k.net_pln != null ? num(k.net_pln) + num(k.vat_pln) : gross * num(k.exchange_rate)
    if (!bookGross || !gross) {
      warnings.push(`Faktura ${k.invoice_number || k.ksef_number} (${k.currency}) nie ma kursu – pominięta.`)
      continue
    }
    items.push({
      credit: gross < 0,
      kind: sale ? 'receivable' : 'payable',
      doc: String(k.invoice_number || k.ksef_number || ''),
      date: String(k.issue_date),
      nip: cleanNip(String((sale ? k.buyer_nip : k.seller_nip) ?? '')) || null,
      name: ((sale ? k.buyer_name : k.seller_name) as string) ?? null,
      currency: String(k.currency).toUpperCase(),
      remaining: round2(gross - paidOf(k, gross)),
      bookRate: bookGross / gross,
    })
  }
  // Nierozliczona korekta na minus zmniejsza należność albo zobowiązanie, więc też wchodzi do wyceny (z minusem)
  const open = items
    .filter(i => i.remaining >= 0.01 || (i.credit && i.remaining <= -0.01))
    .map(({ credit: _, ...i }) => i)
  const rates: Record<string, FxRate> = {}
  for (const c of [...new Set(open.map(i => i.currency))]) {
    try {
      // kurs НБУ na 31.12
      const r = await getNbuRate(c, end)
      rates[c] = { rate: r.rate, date: r.date, table: r.table }
    } catch (e) {
      warnings.push(`Brak kursu НБУ ${c} na ${end}: ${(e as Error).message}`)
    }
  }
  return { rows: fxValuation(open, rates), rates, warnings }
}
