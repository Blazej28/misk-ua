import { readCarSplit, splitVat } from '@/lib/vehicles/car-split'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks, fetchAll, rowsIn } from '@/lib/supabase/fetch-all'
import { isMissingTable } from '@/lib/db-missing'
import { cleanNip } from '@/lib/invoicing/validators'
import { getVatRate } from '@/lib/invoicing/vat'
import { faSummary } from '@/lib/jpk/fa-summary'
import type { VatRow } from '@/lib/jpk/vat-register'
import { mulRound, round2 } from '@/lib/utils'
import {
  reliefFor,
  returnsFor,
  sameDebt,
  vatPeriod,
  debtVat,
  type BadDebtView,
  type DebtInvoice,
  type DebtPayment,
  type DebtRecord,
  type DebtRow,
  type DebtSide,
  type DebtStage,
} from './bad-debts'

const TABLE = 'vat_bad_debts'
const COLS = 'id, side, source, invoice_id, stage, period, event_date, net, k, paid, unpaid, currency, doc'

type Row = Record<string, unknown>
type Res<T> = { data: T[] | null; error: { message: string; code?: string } | null }

const ok = <T>(r: Res<T>): T[] => {
  if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code })
  return r.data ?? []
}
const day = (v: unknown) => (v ? String(v).slice(0, 10) : null)

/** Zatwierdzone korekty firmy (wszystkie albo z jednego miesiąca). Przed migracją 496 – pusto. */
export async function approvedBadDebts(companyId: string, period?: string): Promise<DebtRecord[]> {
  const sb = createServiceRoleClient()
  let rows: Row[]
  try {
    rows = await fetchAll<Row>((a, b) => {
      const q = sb.from(TABLE).select(COLS).eq('company_id', companyId)
      return (period ? q.eq('period', period) : q).order('id').range(a, b)
    })
  } catch (e) {
    if (isMissingTable(e as { code?: string; message?: string })) return []
    throw e
  }
  return rows.map(x => ({
    ...(x as unknown as DebtRecord),
    net: Number(x.net),
    paid: Number(x.paid),
    unpaid: Number(x.unpaid),
  }))
}

/** Grupy stawek FA → pola ewidencji. Tylko sprzedaż krajowa z VAT: 23/22, 8/7 i 5%. */
const GROUP_K: Record<string, [string, string]> = {
  '1': ['K_19', 'K_20'],
  '2': ['K_17', 'K_18'],
  '3': ['K_15', 'K_16'],
}

function saleK(groups: { group: string; net: number; vat: number }[]) {
  const k: Record<string, number> = {}
  let net = 0
  for (const g of groups) {
    const map = GROUP_K[g.group]
    if (!map) continue
    k[map[0]] = round2((k[map[0]] ?? 0) + g.net)
    k[map[1]] = round2((k[map[1]] ?? 0) + g.vat)
    net = round2(net + g.net)
  }
  return { k, net }
}

/** Kwota wymagalna w terminie: brutto bez kaucji zatrzymanej do późniejszego dnia. */
const dueGross = (r: Row, gross: number) =>
  round2(gross - (r.retention_released_at ? 0 : Math.min(Math.max(Number(r.retention_amount) || 0, 0), gross)))

/** Wpłaty z tabeli i to, co wiadomo tylko z samej faktury („zapłacona” bez wiersza wpłaty, zapłata z KSeF). */
function withStatus(r: Row, gross: number, payments: DebtPayment[]): DebtPayment[] {
  const sum = round2(payments.reduce((s, p) => s + p.amount, 0))
  const known = r.payment_status === 'paid' ? Math.max(gross, Number(r.paid_amount) || 0) : Number(r.paid_amount) || 0
  const rest = round2(known - sum)
  return rest > 0.004 ? [...payments, { date: day(r.paid_at) ?? String(r.issue_date), amount: rest }] : payments
}

interface Scope {
  /** terminy płatności od–do */
  due?: { from: string | null; to: string }
  /** albo konkretne faktury */
  ids?: string[]
}

interface Filterable<T> {
  gte(column: string, value: string): T
  lte(column: string, value: string): T
  in(column: string, values: string[]): T
}

/** Faktury z zakresu stronami: wskazane (porcjami) albo z terminem płatności od–do. */
async function inScope<T extends Filterable<T>>(scope: Scope, query: (a: number, b: number) => T): Promise<Row[]> {
  const run = (narrow: (q: T) => T) =>
    fetchAll<Row>((a, b) => narrow(query(a, b)) as unknown as PromiseLike<Res<Row>>, { pageSize: 500 })
  if (scope.ids) return (await Promise.all(chunks(scope.ids, 200).map(part => run(q => q.in('id', part))))).flat()
  const { from, to } = scope.due!
  return run(q => (from ? q.lte('due_date', to).gte('due_date', from) : q.lte('due_date', to)))
}

async function loadSales(companyId: string, scope: Scope): Promise<DebtInvoice[]> {
  const sb = createServiceRoleClient()
  const [ownRows, imported] = await Promise.all([
    inScope(scope, (a, b) =>
      sb
        .from('sales_invoices')
        .select(
          'id, kind, number, issue_date, sale_date, due_date, currency, exchange_rate, vat_breakdown, gross_total, buyer_nip, buyer_name, ksef_number, ksef_status, payment_status, paid_amount, paid_at, retention_amount, retention_released_at',
        )
        .eq('company_id', companyId)
        .eq('status', 'issued')
        .not('kind', 'in', '(PRO,ZAL,KOR_ZAL)')
        .is('oss_country', null)
        .gt('gross_total', 0)
        .order('id')
        .range(a, b),
    ),
    inScope(scope, (a, b) =>
      sb
        .from('ksef_imported_invoices')
        .select(
          'id, ksef_number, invoice_number, issue_date, due_date, buyer_nip, buyer_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, exchange_rate, currency, xml_content, review_status, origin, payment_status, paid_amount, paid_at, retention_amount, retention_released_at',
        )
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .gt('gross_amount', 0)
        .order('id')
        .range(a, b),
    ),
  ])
  const extRows = imported.filter(r => r.review_status !== 'hidden' && r.review_status !== 'rejected')
  // Faktura wystawiona w aplikacji wraca z KSeF jako pobrana – liczy się raz
  const ksefNumbers = extRows.map(r => String(r.ksef_number ?? '')).filter(Boolean)
  const mine = new Set(
    ksefNumbers.length
      ? ok(
          (await rowsIn(ksefNumbers, part =>
            sb.from('sales_invoices').select('ksef_number').eq('company_id', companyId).in('ksef_number', part),
          )) as Res<Row>,
        ).map(r => r.ksef_number)
      : [],
  )
  const external = extRows.filter(r => !mine.has(r.ksef_number))

  const pay = async (col: 'invoice_id' | 'ksef_invoice_id', ids: string[]) =>
    ids.length
      ? ok(
          (await rowsIn(ids, part =>
            sb.from('sales_invoice_payments').select(`${col}, amount, payment_date, kind, offset_doc`).in(col, part),
          )) as unknown as Res<Row>,
        )
      : []
  const ownIds = ownRows.map(r => String(r.id))
  const [ownPay, extPay, kors] = await Promise.all([
    pay('invoice_id', ownIds),
    pay(
      'ksef_invoice_id',
      external.map(r => String(r.id)),
    ),
    ownIds.length
      ? rowsIn(ownIds, part =>
          sb
            .from('sales_invoices')
            .select('corrected_invoice_id, number, issue_date, gross_total')
            .eq('company_id', companyId)
            .eq('status', 'issued')
            .lt('gross_total', 0)
            .in('corrected_invoice_id', part),
        ).then(r => ok(r as Res<Row>))
      : Promise.resolve([] as Row[]),
  ])
  const byId = (rows: Row[], col: string) => {
    const m = new Map<string, Row[]>()
    for (const r of rows) m.set(String(r[col]), [...(m.get(String(r[col])) ?? []), r])
    return m
  }
  // Uwolniona kaucja nie jest zapłatą części, której dotyczy ulga
  const toPayments = (rows: Row[] | undefined): DebtPayment[] =>
    (rows ?? [])
      .filter(p => p.kind !== 'retention_release')
      .map(p => ({ date: String(p.payment_date).slice(0, 10), amount: Number(p.amount) || 0 }))
  const ownPayBy = byId(ownPay, 'invoice_id')
  const extPayBy = byId(extPay, 'ksef_invoice_id')
  const korBy = byId(kors, 'corrected_invoice_id')

  const out: DebtInvoice[] = []
  for (const r of ownRows) {
    if (!r.due_date) continue
    const rate = r.currency && r.currency !== 'UAH' ? Number(r.exchange_rate) || 0 : 1
    if (!rate) continue
    const breakdown = (r.vat_breakdown ?? []) as { rate: string; net: number; vat: number; vat_pln?: number }[]
    const { k, net } = saleK(
      breakdown.map(b => ({
        group: getVatRate(b.rate).group,
        net: mulRound(2, Number(b.net), rate),
        vat: rate === 1 ? Number(b.vat) : b.vat_pln != null ? Number(b.vat_pln) : mulRound(2, Number(b.vat), rate),
      })),
    )
    const total = Number(r.gross_total)
    const paidRows = ownPayBy.get(String(r.id)) ?? []
    // Korekta zmniejszająca: jej VAT jest już w ewidencji, więc tej części nikt nie jest winien
    const corrections = (korBy.get(String(r.id)) ?? [])
      .filter(c => !paidRows.some(p => p.offset_doc && p.offset_doc === c.number))
      .map(c => ({ date: String(c.issue_date), amount: -Number(c.gross_total) }))
    out.push({
      side: 'sale',
      source: 'app',
      id: String(r.id),
      number: String(r.number ?? ''),
      issue_date: String(r.issue_date),
      sale_date: day(r.sale_date),
      due_date: String(r.due_date),
      nip: cleanNip(r.buyer_nip as string) || null,
      name: (r.buyer_name as string) ?? null,
      ksef_number: r.ksef_status === 'accepted' ? ((r.ksef_number as string) ?? null) : null,
      currency: String(r.currency ?? 'UAH'),
      total,
      gross: dueGross(r, total),
      net,
      k,
      payments: [...withStatus(r, dueGross(r, total), toPayments(paidRows)), ...corrections],
    })
  }
  for (const r of external) {
    if (!r.due_date) continue
    const foreign = (r.currency ?? 'UAH') !== 'UAH'
    if (foreign && !Number(r.exchange_rate)) continue
    const sum = r.xml_content ? faSummary(String(r.xml_content), Number(r.exchange_rate) || null) : null
    let groups = Object.entries(sum?.groups ?? {}).map(([group, v]) => ({ group, ...v }))
    if (!sum) {
      const net = Number(r.net_pln ?? r.net_amount ?? 0)
      const vat = Number(r.vat_pln ?? r.vat_amount ?? 0)
      const ratio = net ? vat / net : 0
      groups = [{ group: Math.abs(ratio - 0.08) < 0.01 ? '2' : Math.abs(ratio - 0.05) < 0.01 ? '3' : '1', net, vat }]
    }
    if (String(sum?.kind ?? '').startsWith('ZAL')) continue
    const total = Number(r.gross_amount)
    const { k, net } = saleK(groups)
    out.push({
      side: 'sale',
      source: 'ksef',
      id: String(r.id),
      number: String(r.invoice_number ?? r.ksef_number ?? ''),
      issue_date: String(r.issue_date),
      sale_date: sum?.saleDate ?? null,
      due_date: String(r.due_date),
      nip: cleanNip(r.buyer_nip as string) || null,
      name: (r.buyer_name as string) ?? null,
      ksef_number: (r.ksef_number as string) ?? null,
      currency: String(r.currency ?? 'UAH'),
      total,
      gross: dueGross(r, total),
      net,
      k,
      payments: withStatus(r, dueGross(r, total), toPayments(extPayBy.get(String(r.id)))),
    })
  }
  return out
}

/** VAT odliczony z faktury zakupu: przy podziale na auta suma części, inaczej 50% albo 100% całości. */
function deductedVat(r: Row): number {
  const vat = Number(r.vat_pln ?? r.vat_amount ?? 0)
  const split = readCarSplit(r.car_split)
  return split
    ? splitVat(split, Number(r.net_pln ?? r.net_amount ?? 0), vat).vat
    : mulRound(2, vat, r.vat_deduction === '50' ? 0.5 : 1)
}

async function loadPurchases(companyId: string, scope: Scope): Promise<DebtInvoice[]> {
  const sb = createServiceRoleClient()
  const rows = (
    await inScope(scope, (a, b) =>
      sb
        .from('ksef_imported_invoices')
        .select(
          'id, invoice_number, ksef_number, issue_date, due_date, seller_nip, seller_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, vat_deduction, car_split, currency, exchange_rate, origin, payment_status, paid_amount, paid_at, retention_amount, retention_released_at',
        )
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject2')
        .eq('booking_type', 'cost')
        .gt('gross_amount', 0)
        .gt('vat_amount', 0)
        .or('vat_deduction.is.null,vat_deduction.neq.0')
        .order('id')
        .range(a, b),
    )
  ).filter(r => r.due_date && ((r.currency ?? 'UAH') === 'UAH' || Number(r.exchange_rate)))
  const ids = rows.map(r => String(r.id))
  const paid = ids.length
    ? ok(
        (await rowsIn(ids, part =>
          sb
            .from('purchase_invoice_payments')
            .select('ksef_invoice_id, amount, payment_date')
            .in('ksef_invoice_id', part),
        )) as Res<Row>,
      )
    : []
  return rows.map(r => {
    const payments = paid
      .filter(p => p.ksef_invoice_id === r.id)
      .map(p => ({ date: String(p.payment_date).slice(0, 10), amount: Math.abs(Number(p.amount) || 0) }))
    const total = Number(r.gross_amount)
    const outside = r.origin && r.origin !== 'ksef'
    return {
      side: 'purchase',
      source: 'ksef',
      id: String(r.id),
      number: String(r.invoice_number || (outside ? '' : r.ksef_number) || ''),
      issue_date: String(r.issue_date),
      sale_date: null,
      due_date: String(r.due_date),
      nip: cleanNip(r.seller_nip as string) || null,
      name: (r.seller_name as string) ?? null,
      ksef_number: outside ? null : ((r.ksef_number as string) ?? null),
      currency: String(r.currency ?? 'UAH'),
      total,
      gross: dueGross(r, total),
      net: Number(r.net_pln ?? r.net_amount ?? 0),
      k: { K_46: deductedVat(r) },
      payments: withStatus(r, dueGross(r, total), payments),
    }
  })
}

const load = (companyId: string, side: DebtSide, scope: Scope) =>
  scope.ids && !scope.ids.length
    ? Promise.resolve([])
    : side === 'sale'
      ? loadSales(companyId, scope)
      : loadPurchases(companyId, scope)

const keyOf = (r: { side: string; source: string; invoice_id: string }) => `${r.side}:${r.source}:${r.invoice_id}`

export interface BadDebts {
  sales: BadDebtView[]
  purchases: BadDebtView[]
}

const shift = (iso: string, days: number) =>
  new Date(new Date(`${iso}T12:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10)

/**
 * Korekty złych długów okresu, w którym jest miesiąc `ym`: do zatwierdzenia i zatwierdzone.
 * `earlier` – także wcześniejsze okresy, w których korekty nie zatwierdzono.
 */
export async function loadBadDebts(
  companyId: string,
  ym: string,
  opts: { quarterly: boolean; earlier?: boolean },
): Promise<BadDebts> {
  const period = vatPeriod(ym, opts.quarterly)
  const wanted = (p: string) => (opts.earlier ? p <= period.months.at(-1)! : period.months.includes(p))
  const due = {
    from: opts.earlier ? `${Number(ym.slice(0, 4)) - 4}-01-01` : shift(period.from, -90),
    to: shift(period.to, -90),
  }
  const approved = await approvedBadDebts(companyId)
  const side = async (s: DebtSide): Promise<BadDebtView[]> => {
    const records = approved.filter(r => r.side === s)
    const reliefs = records.filter(r => r.stage === 'relief')
    const reliefBy = new Map(reliefs.map(r => [keyOf(r), r]))
    const [candidates, relieved] = await Promise.all([
      load(companyId, s, { due }),
      load(companyId, s, { ids: [...new Set(reliefs.map(r => r.invoice_id))] }),
    ])
    const views: BadDebtView[] = []
    const used = new Set<string>()
    const push = (row: DebtRow, rec: DebtRecord | undefined, stale = false) => {
      if (rec) used.add(rec.id)
      views.push({
        ...row,
        approvedId: rec?.id ?? null,
        problem: stale ? 'stale' : rec && !sameDebt(row, rec) ? 'changed' : null,
      })
    }
    for (const inv of candidates) {
      if (reliefBy.has(`${s}:${inv.source}:${inv.id}`)) continue
      const row = reliefFor(inv, opts.quarterly)
      if (row && wanted(row.period)) push(row, undefined)
    }
    const invoices = new Map(relieved.map(i => [`${s}:${i.source}:${i.id}`, i]))
    for (const rec of reliefs) {
      const inv = invoices.get(keyOf(rec))
      const r = returnsFor(rec, inv?.payments ?? [], opts.quarterly)
      if (wanted(rec.period)) push({ ...fromRecord(rec), day90: shift(rec.event_date, 90) }, rec, r.stale)
      for (const row of r.rows)
        if (wanted(row.period))
          push(
            row,
            records.find(x => x.stage === 'return' && x.period === row.period && keyOf(x) === keyOf(row)),
          )
    }
    // Zatwierdzone zwiększenie, którego już nic nie uzasadnia (cofnięta wpłata)
    for (const rec of records)
      if (rec.stage === 'return' && wanted(rec.period) && !used.has(rec.id))
        views.push({ ...fromRecord(rec), approvedId: rec.id, problem: 'changed' })
    return views.sort(
      (a, b) =>
        a.period.localeCompare(b.period) || a.stage.localeCompare(b.stage) || a.number.localeCompare(b.number, 'pl'),
    )
  }
  const [sales, purchases] = await Promise.all([side('sale'), side('purchase')])
  return { sales, purchases }
}

function fromRecord(r: DebtRecord): DebtRow {
  return {
    ...r.doc,
    side: r.side,
    source: r.source,
    invoice_id: r.invoice_id,
    stage: r.stage,
    period: r.period,
    event_date: r.event_date,
    day90: null,
    currency: r.currency,
    paid: r.paid,
    unpaid: r.unpaid,
    net: r.net,
    vat: debtVat(r.k),
    k: r.k,
  }
}

export interface DebtRef {
  side: DebtSide
  source: 'app' | 'ksef'
  invoice_id: string
  stage: DebtStage
  period: string
}

/** Zatwierdza korektę. Kwoty liczy serwer z faktury i wpłat, z żądania bierze tylko wskazanie dokumentu. */
export async function approveBadDebt(
  companyId: string,
  ref: DebtRef,
  opts: { quarterly: boolean; userId: string },
): Promise<{ row?: DebtRow; error?: string; status?: number }> {
  const [inv] = (await load(companyId, ref.side, { ids: [ref.invoice_id] })).filter(i => i.source === ref.source)
  if (!inv) return { error: 'Nie znaleziono faktury', status: 404 }
  const mine = (await approvedBadDebts(companyId)).filter(r => keyOf(r) === keyOf(ref))
  const relief = mine.find(r => r.stage === 'relief')
  let row: DebtRow | null | undefined
  if (ref.stage === 'relief') {
    if (relief) return { error: 'Ta korekta jest już zatwierdzona', status: 409 }
    row = reliefFor(inv, opts.quarterly)
    if (row?.period !== ref.period) row = null
  } else if (relief) row = returnsFor(relief, inv.payments, opts.quarterly).rows.find(r => r.period === ref.period)
  if (!row) return { error: 'Dane faktury albo wpłaty się zmieniły. Odśwież listę i sprawdź kwoty.', status: 409 }
  const values = {
    company_id: companyId,
    side: row.side,
    source: row.source,
    invoice_id: row.invoice_id,
    stage: row.stage,
    period: row.period,
    event_date: row.event_date,
    net: row.net,
    k: row.k,
    paid: row.paid,
    unpaid: row.unpaid,
    currency: row.currency,
    doc: {
      number: row.number,
      issue_date: row.issue_date,
      sale_date: row.sale_date,
      due_date: row.due_date,
      nip: row.nip,
      name: row.name,
      ksef_number: row.ksef_number,
    },
    approved_by: opts.userId,
    approved_at: new Date().toISOString(),
  }
  const table = createServiceRoleClient().from(TABLE)
  // Zwiększenie po kolejnej wpłacie w tym samym miesiącu zastępuje poprzednie; ulga jest jedna na fakturę
  const { error } =
    ref.stage === 'relief'
      ? await table.insert(values)
      : await table.upsert(values, { onConflict: 'company_id,side,source,invoice_id,stage,period' })
  if (error?.code === '23505') return { error: 'Ta korekta jest już zatwierdzona', status: 409 }
  if (error) throw new Error(error.message)
  return { row }
}

/** Cofa zatwierdzenie. Ulgi nie da się cofnąć, dopóki jest do niej zatwierdzone zwiększenie po zapłacie. */
export async function undoBadDebt(
  companyId: string,
  id: string,
): Promise<{ period?: string; error?: string; status?: number }> {
  const all = await approvedBadDebts(companyId)
  const rec = all.find(r => r.id === id)
  if (!rec) return { error: 'Nie znaleziono zatwierdzonej korekty', status: 404 }
  if (rec.stage === 'relief' && all.some(r => r.stage === 'return' && keyOf(r) === keyOf(rec)))
    return { error: 'Najpierw cofnij zatwierdzone zwiększenie VAT po zapłacie tej faktury', status: 409 }
  const { error } = await createServiceRoleClient().from(TABLE).delete().eq('id', id).eq('company_id', companyId)
  if (error) throw new Error(error.message)
  return { period: rec.period }
}

const NOTE: Record<`${DebtSide}_${DebtStage}`, string> = {
  sale_relief: 'Ulga na złe długi: zmniejszenie VAT należnego (art. 89a ust. 1)',
  sale_return: 'Zapłata po uldze na złe długi: zwiększenie VAT należnego (art. 89a ust. 4)',
  purchase_relief: 'Niezapłacona faktura: zmniejszenie odliczonego VAT (art. 89b ust. 1)',
  purchase_return: 'Zapłata zaległej faktury: odliczenie VAT wraca (art. 89b ust. 4)',
}

/** Wiersze ewidencji VAT z zatwierdzonych korekt miesiąca. */
export async function badDebtRegisterRows(
  companyId: string,
  period: string,
): Promise<{ sales: VatRow[]; purchases: VatRow[] }> {
  const rows = (await approvedBadDebts(companyId, period)).map((r): { side: DebtSide; row: VatRow } => ({
    side: r.side,
    row: {
      lp: 0,
      source: 'zd',
      id: r.id,
      doc_number: r.doc.number,
      issue_date: r.doc.issue_date,
      other_date: r.doc.sale_date && r.doc.sale_date !== r.doc.issue_date ? r.doc.sale_date : null,
      ksef_number: r.doc.ksef_number,
      mark: r.doc.ksef_number ? 'KSEF' : 'BFK',
      country: null,
      counterparty_id: r.doc.nip || 'BRAK',
      counterparty_name: r.doc.name || 'BRAK',
      doc_type: null,
      gtu: [],
      k: r.k,
      badDebt: { stage: r.stage, date: r.event_date },
      warnings: [NOTE[`${r.side}_${r.stage}`]],
    },
  }))
  const pick = (side: DebtSide) =>
    rows
      .filter(r => r.side === side)
      .map(r => r.row)
      .sort((a, b) => a.doc_number.localeCompare(b.doc_number, 'pl'))
  return { sales: pick('sale'), purchases: pick('purchase') }
}
