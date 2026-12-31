import { readCarSplit, scaleParts, type ScaledPart } from '@/lib/vehicles/car-split'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks, fetchAll, allRows } from '@/lib/supabase/fetch-all'
import { isMissingTable } from '@/lib/db-missing'
import { cleanNip } from '@/lib/invoicing/validators'
import { loadAssets, monthlyBookTax } from '@/lib/assets/server'
import { monthBounds, reverseChargeRow } from '@/lib/jpk/vat-register'
import { COST_ACCOUNT_BY_CATEGORY } from './chart'
import { rmkEntries, type Prepayment } from './rmk'
import { round2 } from '@/lib/utils'
import { zusBenefitsByList } from '@/lib/hr/payroll-cost'
import { advanceValue, advancesValue, type AdvanceAmounts } from '@/lib/invoicing/advances-core'
import { paidOrders } from '@/lib/invoicing/delivered-orders'
import { FX_REALIZED_GAIN, FX_REALIZED_LOSS } from './fx-accounts'

/**
 * Schematy księgowań automatycznych (dekretacja) dla pełnej księgowości.
 * Z dokumentów w aplikacji powstają propozycje dowodów do bufora dziennika:
 *  - sprzedaż (aplikacja i KSeF): Wn 201 brutto / Ma 700 netto / Ma 222 VAT,
 *  - zakup z KSeF zaksięgowany jako koszt: Wn konto kosztu wg kategorii / Wn 221 VAT odliczony / Ma 202 brutto,
 *    a przy odwrotnym obciążeniu także VAT należny Ma 222,
 *  - wyciąg bankowy: wpływ Wn 130 / Ma 201 (albo 249), wydatek Wn 202 (albo 249) / Ma 130,
 *  - lista płac: Wn 404 / Ma 231, Wn 405 / Ma 229 (składki pracodawcy),
 *  - amortyzacja: Wn 400 / Ma 071 (ŚT) albo 072 (WNiP),
 *  - RMK (harmonogramy z Księgowość → „RMK”): Wn konto kosztu / Ma 640 co miesiąc.
 * Każda propozycja ma klucz źródła, więc ponowne generowanie nie dubluje dowodów.
 */

/** Konto amortyzacji niestanowiącej kosztu podatkowego (nadwyżka bilansowa, auto ponad limit); znacznik NKUP. */
export const NKUP_DEPRECIATION_ACCOUNT = '400-NKUP'

export interface GlLineInput {
  account_number: string
  side: 'Wn' | 'Ma'
  amount: number
  description?: string | null
  counterparty_nip?: string | null
  counterparty_name?: string | null
  settlement_doc?: string | null
  due_date?: string | null
}

export interface GlEntryInput {
  journal: 'BO' | 'SPR' | 'ZAK' | 'BANK' | 'KAS' | 'PLA' | 'AM' | 'PK' | 'ZAM'
  doc_number: string
  doc_date: string
  operation_date?: string | null
  booking_date: string
  description: string
  counterparty_nip?: string | null
  counterparty_name?: string | null
  source_key?: string | null
  lines: GlLineInput[]
  /** pewność propozycji 0–100 i uzasadnienie (skrypt 189) */
  ai_confidence?: number | null
  ai_reason?: string | null
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Sprawdza bilansowanie dowodu: suma Wn = suma Ma, kwoty niezerowe. */
export function validateEntry(e: GlEntryInput): string | null {
  if (!e.lines.length) return 'Dowód nie ma zapisów'
  // Kwoty jak w zapisie do bazy (insertEntry: round2 każdej pozycji, numeric(15,2)): 0,004 to zero, a suma
  // nieokrąglonych pozycji (0,005 + 0,005 = 0,01) mogła się bilansować, choć zapisane 0,01 + 0,01 ≠ 0,01 (test)
  const amounts = e.lines.map(l => round2(Number(l.amount)))
  if (e.lines.some((l, i) => !l.account_number || !Number.isFinite(amounts[i]) || amounts[i] === 0))
    return 'Każdy zapis musi mieć konto i kwotę'
  if (amounts.some(a => Math.abs(a) > 9_999_999_999_999.99)) return 'Kwota zapisu jest zbyt duża'
  if (e.lines.some(l => l.side !== 'Wn' && l.side !== 'Ma')) return 'Każdy zapis musi być po stronie Wn albo Ma'
  const sum = (side: 'Wn' | 'Ma') => round2(e.lines.reduce((s, l, i) => (l.side === side ? s + amounts[i] : s), 0))
  const wn = sum('Wn')
  const ma = sum('Ma')
  if (wn !== ma) return `Dowód się nie bilansuje: Wn ${wn.toFixed(2)} ≠ Ma ${ma.toFixed(2)}`
  return null
}

function clean(lines: GlLineInput[]): GlLineInput[] {
  return lines
    .map(l => ({ ...l, amount: round2(l.amount) }))
    .filter(l => l.amount !== 0)
    .map(l => (l.amount < 0 ? { ...l, amount: -l.amount, side: l.side === 'Wn' ? 'Ma' : 'Wn' } : l))
}

/** Co propozycje pominęły (żeby księgowa wiedziała, co zadekretować ręcznie). */
export interface ProposeInfo {
  /** Operacje z wyciągów w walucie innej niż PLN: bez propozycji do czasu obsługi kursów. */
  foreignBankSkipped: number
}

/**
 * Operacja z wyciągu w walucie obcej nie dostaje propozycji dekretu: kwota w walucie nie jest kwotą w PLN,
 * a przeliczenie wymaga kursu (art. 30 ust. 2 UoR – polityka rachunkowości) i różnic kursowych.
 */
export function isForeignCurrency(currency: unknown): boolean {
  const c = String(currency ?? '')
    .trim()
    .toUpperCase()
  return c !== '' && c !== 'UAH'
}

type Db = ReturnType<typeof createServiceRoleClient>
type Page<R> = PromiseLike<{ data: R[] | null; error: { message: string; code?: string } | null }>

/**
 * Wszystkie wiersze z kolumnami nowszymi (`cols`), a na bazie bez migracji z podstawowymi. Inny błąd przerywa:
 * brak danych z powodu awarii wyglądałby jak miesiąc bez dokumentów.
 */
async function allWithFallback<R>(
  build: (cols: string, from: number, to: number) => unknown,
  cols: string,
  base: string,
) {
  try {
    return await fetchAll<R>((a, b) => build(cols, a, b) as Page<R>)
  } catch (e) {
    if (!isMissingTable(e as { code?: string; message?: string })) throw e
    return await fetchAll<R>((a, b) => build(base, a, b) as Page<R>)
  }
}

/** Wiersze o podanych wartościach kolumny – porcjami (długi adres zapytania) i stronami. */
async function rowsIn(db: Db, table: string, cols: string, column: string, values: string[]) {
  const out: Record<string, unknown>[] = []
  for (const part of chunks(values))
    out.push(
      ...(await fetchAll<Record<string, unknown>>(
        (a, b) =>
          db.from(table).select(cols).in(column, part).order('id').range(a, b) as unknown as Page<
            Record<string, unknown>
          >,
      )),
    )
  return out
}

/** Koszt części podzielonej faktury (netto i nieodliczony VAT) zsumowany według konta. */
export function costByAccount(list: [string, ScaledPart][]) {
  const m = new Map<string, number>()
  for (const [account, x] of list) m.set(account, round2((m.get(account) ?? 0) + x.net + x.vat - x.deducted))
  return [...m].map(([account_number, amount]) => ({ account_number, side: 'Wn' as const, amount }))
}

/** Propozycje dowodów za miesiąc (YYYY-MM) z dokumentów firmy (wszystkie strony, także ponad 1000 dokumentów). */
export async function proposeEntries(companyId: string, month: string, info?: ProposeInfo): Promise<GlEntryInput[]> {
  const [year, m] = month.split('-').map(Number)
  const { from, to } = monthBounds(year, m)
  const supabase = createServiceRoleClient()
  const out: GlEntryInput[] = []
  const { data: company, error: companyErr } = await supabase
    .from('companies')
    .select('vat_payer')
    .eq('id', companyId)
    .maybeSingle()
  if (companyErr) throw new Error(companyErr.message)
  const vatPayer = company?.vat_payer !== false

  // Sprzedaż z aplikacji
  const sales = await fetchAll((a, b) =>
    supabase
      .from('sales_invoices')
      .select(
        'id, kind, number, issue_date, sale_date, due_date, currency, exchange_rate, net_total, vat_total, vat_total_pln, gross_total, buyer_nip, buyer_name, ksef_number, advance_invoices',
      )
      .eq('company_id', companyId)
      .eq('status', 'issued')
      .neq('kind', 'PRO')
      .gte('issue_date', from)
      .lte('issue_date', to)
      .order('id')
      .range(a, b),
  )
  // Zaliczka schodzi z 840 w tej samej kwocie, w jakiej na nie weszła – po kursie faktury zaliczkowej
  const settledIds = [...new Set(sales.flatMap(s => ((s.advance_invoices ?? []) as AdvanceAmounts[]).map(a => a.id)))]
  const advanceRows = settledIds.length
    ? await rowsIn(supabase, 'sales_invoices', 'id, currency, exchange_rate', 'id', settledIds)
    : []
  const ratedAdvances = new Set(advanceRows.filter(z => num(z.exchange_rate) > 0).map(z => String(z.id)))
  const advanceRates = new Map(
    advanceRows.map(z => [String(z.id), z.currency && z.currency !== 'UAH' ? num(z.exchange_rate) || 1 : 1]),
  )
  const own = new Set<string>()
  for (const s of sales) {
    if (s.ksef_number) own.add(s.ksef_number)
    const rate = s.currency && s.currency !== 'UAH' ? num(s.exchange_rate) || 1 : 1
    const net = round2(num(s.net_total) * rate)
    const vat =
      s.currency && s.currency !== 'UAH' ? round2(num(s.vat_total_pln ?? num(s.vat_total) * rate)) : num(s.vat_total)
    const gross = round2(net + vat)
    const nip = cleanNip(s.buyer_nip) || null
    const advance = s.kind === 'ZAL' || s.kind === 'KOR_ZAL'
    // Faktura końcowa: zaliczki przestają być przychodem przyszłych okresów i stają się sprzedażą. Z 840 schodzą po
    // kursie zaliczki, a przychodem są po kursie faktury końcowej (jak w KPiR i w zamknięciu miesiąca). Różnica to
    // zrealizowana różnica kursowa od zaliczki (art. 15a ust. 2 pkt 1 i ust. 3 pkt 1 ustawy o CIT)
    const settled =
      s.kind === 'ROZ'
        ? round2(
            ((s.advance_invoices ?? []) as AdvanceAmounts[]).reduce(
              (t, a) => t + round2(advanceValue(a, vatPayer) * (advanceRates.get(a.id) ?? rate)),
              0,
            ),
          )
        : 0
    // Bez kursu którejś z faktur różnicy nie zgadujemy: przychód zostaje w kwocie, która schodzi z 840
    const rated =
      !isForeignCurrency(s.currency) ||
      (num(s.exchange_rate) > 0 &&
        ((s.advance_invoices ?? []) as AdvanceAmounts[]).every(a => ratedAdvances.has(String(a.id))))
    const sold = settled && rated ? round2(advancesValue(s.advance_invoices, vatPayer) * rate) : settled
    const fx = round2(settled - sold)
    out.push({
      journal: 'SPR',
      doc_number: s.number || 'bez numeru',
      doc_date: s.issue_date,
      operation_date: s.sale_date,
      booking_date: s.issue_date,
      description: advance ? 'Faktura zaliczkowa' : settled ? 'Faktura końcowa z rozliczeniem zaliczek' : 'Sprzedaż',
      counterparty_nip: nip,
      counterparty_name: s.buyer_name,
      source_key: `sale:${s.id}`,
      lines: clean([
        {
          account_number: '201',
          side: 'Wn',
          amount: gross,
          counterparty_nip: nip,
          counterparty_name: s.buyer_name,
          settlement_doc: s.number,
          due_date: s.due_date,
        },
        // zaliczka: przychód przyszłych okresów (840) zamiast 700
        { account_number: advance ? '840' : '700', side: 'Ma', amount: vatPayer ? net : gross },
        ...(vatPayer ? [{ account_number: '222', side: 'Ma' as const, amount: vat }] : []),
        { account_number: '840', side: 'Wn', amount: settled },
        { account_number: '700', side: 'Ma', amount: sold },
        { account_number: FX_REALIZED_GAIN, side: 'Ma', amount: Math.max(0, fx) },
        { account_number: FX_REALIZED_LOSS, side: 'Wn', amount: Math.max(0, -fx) },
      ]),
    })
  }

  // Zamówienia opłacone w całości zaliczkami, bez faktury końcowej: przychód w dniu wydania towaru (840 → 700)
  for (const x of await paidOrders(companyId, vatPayer)) {
    if (!x.date || x.date < from || x.date > to || x.revenuePln == null || x.bookedPln == null) continue
    const fx = round2(x.bookedPln - x.revenuePln)
    out.push({
      journal: 'SPR',
      doc_number: x.numbers,
      doc_date: x.date,
      operation_date: x.date,
      booking_date: x.date,
      description: 'Wydanie towaru: rozliczenie zaliczek na całe zamówienie',
      counterparty_nip: cleanNip(x.buyer.buyer_nip as string) || null,
      counterparty_name: x.buyer.buyer_name as string,
      source_key: `wydanie:${x.id}`,
      lines: clean([
        { account_number: '840', side: 'Wn', amount: x.bookedPln },
        { account_number: '700', side: 'Ma', amount: x.revenuePln },
        { account_number: FX_REALIZED_GAIN, side: 'Ma', amount: Math.max(0, fx) },
        { account_number: FX_REALIZED_LOSS, side: 'Wn', amount: Math.max(0, -fx) },
      ]),
    })
  }

  // Sprzedaż z KSeF spoza aplikacji
  const salesQuery = (cols: string, a: number, b: number) =>
    supabase
      .from('ksef_imported_invoices')
      .select(cols)
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject1')
      .gte('issue_date', from)
      .lte('issue_date', to)
      .order('id')
      .range(a, b)
  const SALES_COLS =
    'id, ksef_number, invoice_number, issue_date, due_date, buyer_nip, buyer_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, review_status'
  const ksefSales = await allWithFallback<{
    id: string
    ksef_number: string
    invoice_number: string | null
    issue_date: string
    due_date: string | null
    buyer_nip: string | null
    buyer_name: string | null
    net_amount: unknown
    vat_amount: unknown
    net_pln: unknown
    vat_pln: unknown
    review_status: string | null
    booking_type?: string | null
    gl_account?: string | null
  }>(salesQuery, `${SALES_COLS}, booking_type, gl_account`, SALES_COLS)
  for (const s of ksefSales) {
    if (s.review_status === 'hidden' || s.review_status === 'rejected' || (s.ksef_number && own.has(s.ksef_number)))
      continue
    const nip = cleanNip(s.buyer_nip) || null
    const net = num(s.net_pln ?? s.net_amount)
    const vat = num(s.vat_pln ?? s.vat_amount)
    out.push({
      journal: 'SPR',
      doc_number: s.invoice_number || s.ksef_number,
      doc_date: s.issue_date,
      booking_date: s.issue_date,
      description: 'Sprzedaż (KSeF)',
      counterparty_nip: nip,
      counterparty_name: s.buyer_name,
      source_key: `ksefs:${s.id}`,
      lines: clean([
        {
          account_number: '201',
          side: 'Wn',
          amount: net + vat,
          counterparty_nip: nip,
          counterparty_name: s.buyer_name,
          settlement_doc: s.invoice_number || s.ksef_number,
          due_date: s.due_date,
        },
        {
          account_number: (s.booking_type === 'revenue' && s.gl_account?.trim()) || '700',
          side: 'Ma',
          amount: vatPayer ? net : net + vat,
        },
        ...(vatPayer ? [{ account_number: '222', side: 'Ma' as const, amount: vat }] : []),
      ]),
    })
  }

  // Zakupy z KSeF zaksięgowane jako koszt
  // gl_account (konto wybrane w „Zaksięguj fakturę”) z migracji 323; bez niej konto wg kategorii KPiR jak dotąd
  const purchaseQuery = (cols: string, a: number, b: number) =>
    supabase
      .from('ksef_imported_invoices')
      .select(cols)
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .eq('booking_type', 'cost')
      .gte('booking_date', from)
      .lte('booking_date', to)
      .order('id')
      .range(a, b)
  const PURCHASE_COLS =
    'id, ksef_number, invoice_number, issue_date, booking_date, due_date, seller_nip, seller_name, net_amount, vat_amount, net_pln, vat_pln, kpir_category, vat_deduction'
  const purchases = await allWithFallback<{
    id: string
    ksef_number: string
    invoice_number: string | null
    issue_date: string
    booking_date: string
    due_date: string | null
    seller_nip: string | null
    seller_name: string | null
    net_amount: unknown
    vat_amount: unknown
    net_pln: unknown
    vat_pln: unknown
    kpir_category: string | null
    vat_deduction: string | null
    gl_account?: string | null
    car_split?: unknown
  }>(purchaseQuery, `${PURCHASE_COLS}, gl_account, car_split`, PURCHASE_COLS)
  // Odwrotne obciążenie (faktura bez VAT): podatek należny nalicza nabywca – ta sama kwota co w rejestrze VAT
  const selfCharged = new Map(
    (vatPayer
      ? await rowsIn(
          supabase,
          'ksef_imported_invoices',
          'id, issue_date, net_amount, net_pln, exchange_rate, currency, xml_content, origin',
          'id',
          purchases.filter(p => !num(p.vat_pln ?? p.vat_amount)).map(p => p.id),
        )
      : []
    ).map(r => [String(r.id), reverseChargeRow(r as Parameters<typeof reverseChargeRow>[0])?.vat ?? 0]),
  )
  for (const p of purchases) {
    const nip = cleanNip(p.seller_nip) || null
    const net = num(p.net_pln ?? p.net_amount)
    const vat = num(p.vat_pln ?? p.vat_amount)
    const share = !vatPayer ? 0 : p.vat_deduction === '0' ? 0 : p.vat_deduction === '50' ? 0.5 : 1
    const vatDue = selfCharged.get(p.id) ?? 0
    // Faktura podzielona na auta: odliczenie i konto kosztu osobno dla każdej części
    const split = readCarSplit(p.car_split)
    const parts = split ? scaleParts(split, net, vat + vatDue, vatPayer) : null
    const vatDeducted = parts ? round2(parts.reduce((s, x) => s + x.deducted, 0)) : round2((vat + vatDue) * share)
    const chosen = p.gl_account?.trim() || null
    const account = chosen ?? COST_ACCOUNT_BY_CATEGORY[p.kpir_category ?? 'other_expenses'] ?? '402'
    out.push({
      // Konto wybrane przez księgową przy księgowaniu faktury: nie podmieniamy go regułami (applyRules)
      ...(chosen ? { ai_confidence: 95, ai_reason: `Konto ${chosen} wybrane przy księgowaniu faktury` } : {}),
      journal: 'ZAK',
      doc_number: p.invoice_number || p.ksef_number,
      doc_date: p.issue_date,
      booking_date: p.booking_date,
      description:
        p.kpir_category === 'fixed_asset'
          ? 'Zakup środka trwałego'
          : p.kpir_category === 'not_tax_cost'
            ? 'Zakup (koszt NKUP)'
            : 'Zakup',
      counterparty_nip: nip,
      counterparty_name: p.seller_name,
      source_key: `ksefz:${p.id}`,
      lines: clean([
        ...(parts
          ? costByAccount(parts.map(x => [chosen ?? COST_ACCOUNT_BY_CATEGORY[x.part.category] ?? '402', x]))
          : [{ account_number: account, side: 'Wn' as const, amount: net + vat + vatDue - vatDeducted }]),
        { account_number: '221', side: 'Wn', amount: vatDeducted },
        { account_number: '222', side: 'Ma', amount: vatDue },
        {
          account_number: '202',
          side: 'Ma',
          amount: net + vat,
          counterparty_nip: nip,
          counterparty_name: p.seller_name,
          settlement_doc: p.invoice_number || p.ksef_number,
          due_date: p.due_date,
        },
      ]),
    })
  }

  // Wyciągi bankowe
  const txQuery = (cols: string, a: number, b: number) =>
    supabase
      .from('bank_transactions')
      .select(cols)
      .eq('company_id', companyId)
      .gte('booking_date', from)
      .lte('booking_date', to)
      .neq('status', 'ignored')
      .order('id')
      .range(a, b)
  // prepaid_account_id z migracji 161 (konta przedpłatowe); bez niej księgujemy jak dotąd
  const TX_COLS = 'id, booking_date, amount, currency, counterparty_name, title, status, transfer_kind'
  const allTxs = await allWithFallback<{
    id: string
    booking_date: string
    amount: unknown
    currency?: string | null
    counterparty_name: string | null
    title: string | null
    status: string
    transfer_kind: string | null
    prepaid_account_id?: string | null
  }>(txQuery, `${TX_COLS}, prepaid_account_id`, TX_COLS)
  // Wyciągi walutowe: bez propozycji (wcześniej kwota w EUR/USD trafiała na 130 i 201/202 jako złotówki)
  const txs = allTxs.filter(t => !isForeignCurrency(t.currency))
  if (info) info.foreignBankSkipped += allTxs.length - txs.length
  const prepaidIds = [...new Set(txs.map(t => t.prepaid_account_id).filter(Boolean))] as string[]
  const prepaidRows = await rowsIn(
    supabase,
    'supplier_prepaid_accounts',
    'id, seller_nip, seller_name',
    'id',
    prepaidIds,
  )
  const prepaidBy = new Map(prepaidRows.map(a => [String(a.id), a]))
  const txIds = txs.map(t => t.id)
  const [sp, pp] = await Promise.all([
    rowsIn(
      supabase,
      'sales_invoice_payments',
      'id, bank_transaction_id, amount, invoice_id, ksef_invoice_id, archived_invoice_id',
      'bank_transaction_id',
      txIds,
    ),
    rowsIn(
      supabase,
      'purchase_invoice_payments',
      'id, bank_transaction_id, amount, ksef_invoice_id',
      'bank_transaction_id',
      txIds,
    ),
  ])
  const idsOf = (rows: Record<string, unknown>[], col: string) =>
    [...new Set(rows.map(x => x[col]).filter(Boolean))] as string[]
  const [saleDocs, ksefDocs] = await Promise.all([
    rowsIn(supabase, 'sales_invoices', 'id, number, buyer_nip, buyer_name', 'id', idsOf(sp, 'invoice_id')),
    rowsIn(
      supabase,
      'ksef_imported_invoices',
      'id, invoice_number, ksef_number, seller_nip, seller_name, buyer_nip, buyer_name, subject_type',
      'id',
      idsOf([...sp, ...pp], 'ksef_invoice_id'),
    ),
  ])
  const saleBy = new Map(saleDocs.map(d => [String(d.id), d]))
  const ksefBy = new Map(ksefDocs.map(d => [String(d.id), d]))
  // Powiązania pogrupowane po operacji (przy tysiącach operacji filtrowanie całej listy na każdą było kwadratowe)
  const byTx = (rows: Record<string, unknown>[]) => {
    const m = new Map<string, Record<string, unknown>[]>()
    for (const x of rows) {
      const k = String(x.bank_transaction_id)
      m.set(k, [...(m.get(k) ?? []), x])
    }
    return m
  }
  const spBy = byTx(sp)
  const ppBy = byTx(pp)
  for (const t of txs) {
    const amount = num(t.amount)
    if (!amount) continue
    const lines: GlLineInput[] = []
    const incoming = amount > 0
    let rest = Math.abs(amount)
    // Wydatek to faktura zakupowa albo zwrot dla klienta (wpłata na minus przy fakturze sprzedaży)
    const sales = spBy.get(t.id) ?? []
    const links = incoming ? sales : [...(ppBy.get(t.id) ?? []), ...sales]
    for (const l of links) {
      const customer = incoming || sales.includes(l)
      const a = Math.min(rest, Math.abs(num(l.amount)))
      if (!a) continue
      rest = round2(rest - a)
      const d = (l.invoice_id ? saleBy.get(String(l.invoice_id)) : ksefBy.get(String(l.ksef_invoice_id))) as
        Record<string, unknown> | undefined
      const nip = cleanNip(String((customer ? d?.buyer_nip : d?.seller_nip) ?? '')) || null
      lines.push({
        account_number: customer ? '201' : '202',
        side: incoming ? 'Ma' : 'Wn',
        amount: a,
        counterparty_nip: nip,
        counterparty_name: String((customer ? d?.buyer_name : d?.seller_name) ?? t.counterparty_name ?? ''),
        settlement_doc: String(d?.number ?? d?.invoice_number ?? d?.ksef_number ?? ''),
      })
    }
    const internal = t.transfer_kind === 'own' || t.transfer_kind === 'vat'
    const prepaid = t.prepaid_account_id ? prepaidBy.get(String(t.prepaid_account_id)) : undefined
    if (rest > 0 && prepaid && !incoming) {
      // Niewykorzystana część zasilenia konta przedpłatowego: przedpłata u dostawcy (saldo Wn na jego rozrachunku)
      lines.push({
        account_number: '202',
        side: 'Wn',
        amount: rest,
        counterparty_nip: cleanNip(String(prepaid.seller_nip ?? '')) || null,
        counterparty_name: String(prepaid.seller_name ?? t.counterparty_name ?? ''),
        settlement_doc: 'Przedpłata',
        description: 'Przedpłata u dostawcy (zasilenie konta)',
      })
      rest = 0
    }
    if (rest > 0) {
      lines.push({
        account_number: internal ? '139' : '249',
        side: incoming ? 'Ma' : 'Wn',
        amount: rest,
        counterparty_name: t.counterparty_name,
        description: internal ? 'Przelew między własnymi rachunkami' : 'Do wyjaśnienia: przypisz konto',
      })
    }
    lines.push({ account_number: '130', side: incoming ? 'Wn' : 'Ma', amount: Math.abs(amount) })
    out.push({
      journal: 'BANK',
      doc_number: `WB ${t.booking_date}`,
      doc_date: t.booking_date,
      booking_date: t.booking_date,
      description: String(t.title || (incoming ? 'Wpływ' : 'Wydatek')).slice(0, 250),
      counterparty_name: t.counterparty_name,
      source_key: `bank:${t.id}`,
      lines: clean(lines),
    })
  }

  // Listy płac
  const { data: payrolls, error: payErr } = await allRows(
    supabase
      .from('payroll_lists')
      .select('id, name, pay_period_end, payment_date, status, total_gross, total_company_contributions')
      .eq('company_id', companyId)
      .neq('status', 'draft')
      .gte('pay_period_end', from)
      .lte('pay_period_end', to),
  )
  if (payErr) throw new Error(payErr.message)
  const zusBenefits = await zusBenefitsByList((payrolls ?? []).map(p => String(p.id)))
  for (const p of payrolls ?? []) {
    const gross = num(p.total_gross)
    // Zasiłek wypłacony w imieniu ZUS: rozrachunek z ZUS (229), nie koszt wynagrodzeń
    const benefits = Math.min(gross, zusBenefits.get(String(p.id)) ?? 0)
    const employer = num(p.total_company_contributions)
    if (!gross && !employer) continue
    out.push({
      journal: 'PLA',
      doc_number: p.name || `LP ${p.pay_period_end}`,
      doc_date: p.pay_period_end,
      booking_date: p.pay_period_end,
      description: 'Lista płac: wynagrodzenia i składki pracodawcy',
      source_key: `pay:${p.id}`,
      lines: clean([
        { account_number: '404', side: 'Wn', amount: round2(gross - benefits) },
        { account_number: '229', side: 'Wn', amount: benefits },
        { account_number: '231', side: 'Ma', amount: gross, settlement_doc: p.name },
        { account_number: '405', side: 'Wn', amount: employer },
        { account_number: '229', side: 'Ma', amount: employer },
      ]),
    })
  }

  // Amortyzacja
  const { assets } = await loadAssets(companyId)
  const dep = monthlyBookTax(assets, year)[m]
  if (dep?.book) {
    // Plan bilansowy w koszty; nadwyżka bilansowa ponad koszt podatkowy (też odpis auta ponad limit) na 400-NKUP
    const nkup = Math.min(dep.nkup, dep.book)
    out.push({
      journal: 'AM',
      doc_number: `AM/${String(m).padStart(2, '0')}/${year}`,
      doc_date: to,
      booking_date: to,
      description: nkup ? `Amortyzacja wg planu bilansowego (w tym NKUP ${nkup.toFixed(2)})` : 'Amortyzacja wg planu',
      source_key: `dep:${month}`,
      lines: clean([
        { account_number: '400', side: 'Wn', amount: round2(dep.book - nkup) },
        { account_number: NKUP_DEPRECIATION_ACCOUNT, side: 'Wn', amount: nkup },
        { account_number: '071', side: 'Ma', amount: dep.st },
        { account_number: '072', side: 'Ma', amount: dep.wnip },
      ]),
    })
  }

  // Rozliczenia międzyokresowe kosztów (RMK, 640) wg harmonogramów; bez skryptu 330 – pomijamy
  const { data: rmk, error: rmkErr } = await allRows(
    supabase
      .from('gl_prepayments')
      .select('id, name, doc_number, cost_account, rmk_account, amount, start_month, months, transfer')
      .eq('company_id', companyId)
      .lte('start_month', month),
  )
  if (rmkErr && !isMissingTable(rmkErr)) throw new Error(rmkErr.message)
  if (rmk?.length) out.push(...rmkEntries(rmk.map(r => ({ ...r, amount: num(r.amount) })) as Prepayment[], month))

  return out.filter(e => e.lines.length >= 2 && !validateEntry(e))
}
