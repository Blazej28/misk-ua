import { createServiceRoleClient } from '@/lib/supabase/server'
import { cleanNip } from '@/lib/invoicing/validators'
import { loadAssets, monthlyDepreciation } from '@/lib/assets/server'
import { monthBounds } from '@/lib/jpk/vat-register'
import { COST_ACCOUNT_BY_CATEGORY } from './chart'

/**
 * Schematy księgowań automatycznych (dekretacja) dla pełnej księgowości.
 * Z dokumentów w aplikacji powstają propozycje dowodów do bufora dziennika:
 *  - sprzedaż (aplikacja i KSeF): Wn 201 brutto / Ma 700 netto / Ma 222 VAT,
 *  - zakup z KSeF zaksięgowany jako koszt: Wn konto kosztu wg kategorii / Wn 221 VAT odliczony / Ma 202 brutto,
 *  - wyciąg bankowy: wpływ Wn 130 / Ma 201 (albo 249), wydatek Wn 202 (albo 249) / Ma 130,
 *  - lista płac: Wn 404 / Ma 231, Wn 405 / Ma 229 (składki pracodawcy),
 *  - amortyzacja: Wn 400 / Ma 071 (ŚT) albo 072 (WNiP).
 * Każda propozycja ma klucz źródła, więc ponowne generowanie nie dubluje dowodów.
 */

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
}

const r2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Sprawdza bilansowanie dowodu: suma Wn = suma Ma, kwoty niezerowe. */
export function validateEntry(e: GlEntryInput): string | null {
  if (!e.lines.length) return 'Dowód nie ma zapisów'
  if (e.lines.some(l => !l.account_number || !(Math.abs(l.amount) > 0))) return 'Każdy zapis musi mieć konto i kwotę'
  const wn = r2(e.lines.filter(l => l.side === 'Wn').reduce((s, l) => s + l.amount, 0))
  const ma = r2(e.lines.filter(l => l.side === 'Ma').reduce((s, l) => s + l.amount, 0))
  if (wn !== ma) return `Dowód się nie bilansuje: Wn ${wn.toFixed(2)} ≠ Ma ${ma.toFixed(2)}`
  return null
}

function clean(lines: GlLineInput[]): GlLineInput[] {
  return lines.map(l => ({ ...l, amount: r2(l.amount) })).filter(l => l.amount !== 0).map(l => (l.amount < 0 ? { ...l, amount: -l.amount, side: l.side === 'Wn' ? 'Ma' : 'Wn' } : l))
}

/** Propozycje dowodów za miesiąc (YYYY-MM) z dokumentów firmy. */
export async function proposeEntries(companyId: string, month: string): Promise<GlEntryInput[]> {
  const [year, m] = month.split('-').map(Number)
  const { from, to } = monthBounds(year, m)
  const supabase = createServiceRoleClient()
  const out: GlEntryInput[] = []
  const { data: company } = await supabase.from('companies').select('vat_payer').eq('id', companyId).maybeSingle()
  const vatPayer = company?.vat_payer !== false

  // ---------- Sprzedaż z aplikacji ----------
  const { data: sales } = await supabase
    .from('sales_invoices')
    .select('id, kind, number, issue_date, sale_date, due_date, currency, exchange_rate, net_total, vat_total, vat_total_pln, gross_total, buyer_nip, buyer_name, ksef_number')
    .eq('company_id', companyId)
    .eq('status', 'issued')
    .neq('kind', 'PRO')
    .gte('issue_date', from)
    .lte('issue_date', to)
  const own = new Set<string>()
  for (const s of sales ?? []) {
    if (s.ksef_number) own.add(s.ksef_number)
    const rate = s.currency && s.currency !== 'UAH' ? num(s.exchange_rate) || 1 : 1
    const net = r2(num(s.net_total) * rate)
    const vat = s.currency && s.currency !== 'UAH' ? r2(num(s.vat_total_pln ?? num(s.vat_total) * rate)) : num(s.vat_total)
    const gross = r2(net + vat)
    const nip = cleanNip(s.buyer_nip) || null
    const advance = s.kind === 'ZAL' || s.kind === 'KOR_ZAL'
    out.push({
      journal: 'SPR',
      doc_number: s.number || 'bez numeru',
      doc_date: s.issue_date,
      operation_date: s.sale_date,
      booking_date: s.issue_date,
      description: advance ? 'Faktura zaliczkowa' : 'Sprzedaż',
      counterparty_nip: nip,
      counterparty_name: s.buyer_name,
      source_key: `sale:${s.id}`,
      lines: clean([
        { account_number: '201', side: 'Wn', amount: gross, counterparty_nip: nip, counterparty_name: s.buyer_name, settlement_doc: s.number, due_date: s.due_date },
        // zaliczka: przychód przyszłych okresów (840) zamiast 700
        { account_number: advance ? '840' : '700', side: 'Ma', amount: vatPayer ? net : gross },
        ...(vatPayer ? [{ account_number: '222', side: 'Ma' as const, amount: vat }] : []),
      ]),
    })
  }

  // ---------- Sprzedaż z KSeF spoza aplikacji ----------
  const { data: ksefSales } = await supabase
    .from('ksef_imported_invoices')
    .select('id, ksef_number, invoice_number, issue_date, due_date, buyer_nip, buyer_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, review_status')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject1')
    .gte('issue_date', from)
    .lte('issue_date', to)
  for (const s of ksefSales ?? []) {
    if (s.review_status === 'hidden' || s.review_status === 'rejected' || (s.ksef_number && own.has(s.ksef_number))) continue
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
        { account_number: '201', side: 'Wn', amount: net + vat, counterparty_nip: nip, counterparty_name: s.buyer_name, settlement_doc: s.invoice_number || s.ksef_number, due_date: s.due_date },
        { account_number: '700', side: 'Ma', amount: vatPayer ? net : net + vat },
        ...(vatPayer ? [{ account_number: '222', side: 'Ma' as const, amount: vat }] : []),
      ]),
    })
  }

  // ---------- Zakupy z KSeF zaksięgowane jako koszt ----------
  const { data: purchases } = await supabase
    .from('ksef_imported_invoices')
    .select('id, ksef_number, invoice_number, issue_date, booking_date, due_date, seller_nip, seller_name, net_amount, vat_amount, net_pln, vat_pln, kpir_category, vat_deduction')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .eq('booking_type', 'cost')
    .gte('booking_date', from)
    .lte('booking_date', to)
  for (const p of purchases ?? []) {
    const nip = cleanNip(p.seller_nip) || null
    const net = num(p.net_pln ?? p.net_amount)
    const vat = num(p.vat_pln ?? p.vat_amount)
    const share = !vatPayer ? 0 : p.vat_deduction === '0' ? 0 : p.vat_deduction === '50' ? 0.5 : 1
    const vatDeducted = r2(vat * share)
    const account = COST_ACCOUNT_BY_CATEGORY[p.kpir_category ?? 'other_expenses'] ?? '402'
    out.push({
      journal: 'ZAK',
      doc_number: p.invoice_number || p.ksef_number,
      doc_date: p.issue_date,
      booking_date: p.booking_date,
      description: p.kpir_category === 'fixed_asset' ? 'Zakup środka trwałego' : p.kpir_category === 'not_tax_cost' ? 'Zakup (koszt NKUP)' : 'Zakup',
      counterparty_nip: nip,
      counterparty_name: p.seller_name,
      source_key: `ksefz:${p.id}`,
      lines: clean([
        { account_number: account, side: 'Wn', amount: net + vat - vatDeducted },
        { account_number: '221', side: 'Wn', amount: vatDeducted },
        { account_number: '202', side: 'Ma', amount: net + vat, counterparty_nip: nip, counterparty_name: p.seller_name, settlement_doc: p.invoice_number || p.ksef_number, due_date: p.due_date },
      ]),
    })
  }

  // ---------- Wyciągi bankowe ----------
  const txQuery = (cols: string) =>
    supabase.from('bank_transactions').select(cols).eq('company_id', companyId).gte('booking_date', from).lte('booking_date', to).neq('status', 'ignored')
  // prepaid_account_id z migracji 161 (konta przedpłatowe); bez niej księgujemy jak dotąd
  let txRes = await txQuery('id, booking_date, amount, counterparty_name, title, status, transfer_kind, prepaid_account_id')
  if (txRes.error) txRes = await txQuery('id, booking_date, amount, counterparty_name, title, status, transfer_kind')
  const txs = (txRes.data ?? []) as unknown as { id: string; booking_date: string; amount: unknown; counterparty_name: string | null; title: string | null; status: string; transfer_kind: string | null; prepaid_account_id?: string | null }[]
  const prepaidIds = [...new Set(txs.map(t => t.prepaid_account_id).filter(Boolean))] as string[]
  const { data: prepaidRows } = prepaidIds.length
    ? await supabase.from('supplier_prepaid_accounts').select('id, seller_nip, seller_name').in('id', prepaidIds)
    : { data: [] as Record<string, unknown>[] }
  const prepaidBy = new Map((prepaidRows ?? []).map(a => [String(a.id), a]))
  const txIds = txs.map(t => t.id)
  const [{ data: sp }, { data: pp }] = txIds.length
    ? await Promise.all([
        supabase.from('sales_invoice_payments').select('bank_transaction_id, amount, invoice_id, ksef_invoice_id').in('bank_transaction_id', txIds),
        supabase.from('purchase_invoice_payments').select('bank_transaction_id, amount, ksef_invoice_id').in('bank_transaction_id', txIds),
      ])
    : [{ data: [] as Record<string, unknown>[] }, { data: [] as Record<string, unknown>[] }]
  const saleIds = [...new Set((sp ?? []).map(x => x.invoice_id).filter(Boolean))] as string[]
  const ksefIds = [...new Set([...(sp ?? []), ...(pp ?? [])].map(x => x.ksef_invoice_id).filter(Boolean))] as string[]
  const [{ data: saleDocs }, { data: ksefDocs }] = await Promise.all([
    saleIds.length ? supabase.from('sales_invoices').select('id, number, buyer_nip, buyer_name').in('id', saleIds) : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    ksefIds.length ? supabase.from('ksef_imported_invoices').select('id, invoice_number, ksef_number, seller_nip, seller_name, buyer_nip, buyer_name, subject_type').in('id', ksefIds) : Promise.resolve({ data: [] as Record<string, unknown>[] }),
  ])
  const saleBy = new Map((saleDocs ?? []).map(d => [String(d.id), d]))
  const ksefBy = new Map((ksefDocs ?? []).map(d => [String(d.id), d]))
  for (const t of txs) {
    const amount = num(t.amount)
    if (!amount) continue
    const lines: GlLineInput[] = []
    const incoming = amount > 0
    let rest = Math.abs(amount)
    const links = (incoming ? sp ?? [] : pp ?? []).filter(x => x.bank_transaction_id === t.id) as Record<string, unknown>[]
    for (const l of links) {
      const a = Math.min(rest, Math.abs(num(l.amount)))
      if (!a) continue
      rest = r2(rest - a)
      const d = (l.invoice_id ? saleBy.get(String(l.invoice_id)) : ksefBy.get(String(l.ksef_invoice_id))) as Record<string, unknown> | undefined
      const nip = cleanNip(String((incoming ? d?.buyer_nip : d?.seller_nip) ?? '')) || null
      lines.push({
        account_number: incoming ? '201' : '202',
        side: incoming ? 'Ma' : 'Wn',
        amount: a,
        counterparty_nip: nip,
        counterparty_name: String((incoming ? d?.buyer_name : d?.seller_name) ?? t.counterparty_name ?? ''),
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

  // ---------- Listy płac ----------
  const { data: payrolls } = await supabase
    .from('payroll_lists')
    .select('id, name, pay_period_end, payment_date, status, total_gross, total_company_contributions')
    .eq('company_id', companyId)
    .neq('status', 'draft')
    .gte('pay_period_end', from)
    .lte('pay_period_end', to)
  for (const p of payrolls ?? []) {
    const gross = num(p.total_gross)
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
        { account_number: '404', side: 'Wn', amount: gross },
        { account_number: '231', side: 'Ma', amount: gross, settlement_doc: p.name },
        { account_number: '405', side: 'Wn', amount: employer },
        { account_number: '229', side: 'Ma', amount: employer },
      ]),
    })
  }

  // ---------- Amortyzacja ----------
  const { assets } = await loadAssets(companyId)
  const dep = monthlyDepreciation(assets, year)[m]
  if (dep?.amount) {
    const kindBy = new Map(assets.map(a => [a.id, a.kind]))
    const st = r2(dep.items.filter(i => kindBy.get(i.id) !== 'wnip').reduce((s, i) => s + i.amount, 0))
    const wnip = r2(dep.items.filter(i => kindBy.get(i.id) === 'wnip').reduce((s, i) => s + i.amount, 0))
    out.push({
      journal: 'AM',
      doc_number: `AM/${String(m).padStart(2, '0')}/${year}`,
      doc_date: to,
      booking_date: to,
      description: 'Amortyzacja wg planu',
      source_key: `dep:${month}`,
      lines: clean([
        { account_number: '400', side: 'Wn', amount: st + wnip },
        { account_number: '071', side: 'Ma', amount: st },
        { account_number: '072', side: 'Ma', amount: wnip },
      ]),
    })
  }

  return out.filter(e => e.lines.length >= 2 && !validateEntry(e))
}
