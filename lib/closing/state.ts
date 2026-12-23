import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildVatRegister, monthBounds, type TaxDateBasis } from '@/lib/jpk/vat-register'
import { round2 } from '@/lib/jpk/fa-summary'
import { incomeTaxRule, estimateIncomeTax, type IncomeTaxRule } from './tax'

/**
 * Stan miesiąca firmy z punktu widzenia rozliczenia: VAT, przychód, koszty, dochód
 * i lista dokumentów (pozycje), które na to wpływają. Służy do zamknięcia miesiąca
 * i do wykrywania zmian po zamknięciu.
 */

const SALES_NET = ['K_10', 'K_11', 'K_13', 'K_15', 'K_17', 'K_19', 'K_21', 'K_22']
const SALES_VAT = ['K_16', 'K_18', 'K_20']
const PURCHASE_NET = ['K_40', 'K_42']
const PURCHASE_VAT = ['K_41', 'K_43']
/** Dokumenty z „Moich dokumentów”, które mogą zmieniać VAT albo dochód */
const DOC_SALES = new Set(['sales_invoice'])
const DOC_COSTS = new Set(['invoice', 'cost_invoice', 'receipt'])

export interface MonthItem {
  label: string
  source: 'faktura' | 'ksef' | 'dokument'
  /** VAT należny (+) albo naliczony do odliczenia (−) */
  vat: number
  revenue: number
  cost: number
  /** dokument bez kwot (np. zdjęcie bez odczytu AI) */
  unknown?: boolean
}

export interface MonthTotals {
  vat_due: number
  vat_deductible: number
  vat_to_pay: number
  revenue: number
  costs: number
  income: number
  income_tax: number
  income_tax_label: string
}

export interface MonthState {
  totals: MonthTotals
  items: Record<string, MonthItem>
  rule: IncomeTaxRule
  warnings: string[]
}

const sum = (k: Record<string, number>, keys: string[]) => keys.reduce((s, key) => s + (k[key] ?? 0), 0)

export function parseMonth(month: string): { year: number; m: number } | null {
  const r = /^(\d{4})-(\d{2})$/.exec(month)
  if (!r) return null
  const m = Number(r[2])
  if (m < 1 || m > 12) return null
  return { year: Number(r[1]), m }
}

export async function computeMonthState(companyId: string, month: string): Promise<MonthState> {
  const p = parseMonth(month)
  if (!p) throw new Error('Nieprawidłowy miesiąc')
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: settings }] = await Promise.all([
    supabase.from('companies').select('tax_form, ryczalt_rate, vat_payer').eq('id', companyId).maybeSingle(),
    supabase.from('invoice_settings').select('jpk_tax_basis').eq('company_id', companyId).maybeSingle(),
  ])
  const basis: TaxDateBasis = (settings as { jpk_tax_basis?: string } | null)?.jpk_tax_basis === 'issue' ? 'issue' : 'sale'
  const reg = await buildVatRegister(companyId, p.year, p.m, basis)
  const items: Record<string, MonthItem> = {}

  for (const r of reg.sales) {
    items[`${r.source}:${r.id}`] = {
      label: `Sprzedaż ${r.doc_number || 'bez numeru'} (${r.counterparty_name})`,
      source: r.source === 'app' ? 'faktura' : 'ksef',
      vat: round2(sum(r.k, SALES_VAT)),
      revenue: round2(sum(r.k, SALES_NET)),
      cost: 0,
    }
  }
  for (const r of reg.purchases) {
    items[`ksef:${r.id}`] = {
      label: `Zakup ${r.doc_number || 'bez numeru'} (${r.counterparty_name})`,
      source: 'ksef',
      vat: -round2(sum(r.k, PURCHASE_VAT)),
      revenue: 0,
      cost: round2(sum(r.k, PURCHASE_NET)),
    }
  }

  // Koszty z KSeF bez odliczenia VAT nie trafiają do rejestru VAT, ale są kosztem
  const { from, to } = monthBounds(p.year, p.m)
  const { data: noVatCosts } = await supabase
    .from('ksef_imported_invoices')
    .select('id, invoice_number, ksef_number, seller_name, net_amount, net_pln')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .eq('booking_type', 'cost')
    .eq('vat_deduction', '0')
    .gte('booking_date', from)
    .lte('booking_date', to)
  for (const r of noVatCosts ?? []) {
    items[`ksef:${r.id}`] = {
      label: `Zakup ${r.invoice_number || r.ksef_number || 'bez numeru'} (${r.seller_name || 'BRAK'})`,
      source: 'ksef',
      vat: 0,
      revenue: 0,
      cost: round2(Number(r.net_pln ?? r.net_amount ?? 0)),
    }
  }

  // Faktury zakupowe z KSeF z tego miesiąca, których nikt jeszcze nie zaksięgował: nie ma ich w kosztach ani w VAT naliczonym
  const { data: unbooked } = await supabase
    .from('ksef_imported_invoices')
    .select('net_amount, vat_amount, net_pln, vat_pln')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .eq('booking_type', 'none')
    .eq('review_status', 'new')
    // Prywatne zakupy (do zwrotu firmie) nie czekają na zaksięgowanie
    .is('private_status', null)
    .gte('issue_date', from)
    .lte('issue_date', to)

  // Dokumenty dodane przez klienta albo księgową (faktury, paragony spoza KSeF)
  const { data: docs } = await supabase
    .from('documents')
    .select('id, document_type, file_name, original_file_name, month, doc_date, related_invoice_id, ai_net_amount, ai_vat_amount, ai_invoice_number, ai_contractor_name, amount')
    .eq('company_id', companyId)
    // Zdjęcie faktury, która jest już w KSeF / w Fakturach sprzedaży, albo dubel – liczy się tylko raz
    .is('duplicate_of', null)
    .is('ksef_invoice_id', null)
    .is('sales_invoice_id', null)
    .or(`month.eq.${month},and(month.is.null,doc_date.gte.${from},doc_date.lte.${to})`)
  for (const d of docs ?? []) {
    const type = String(d.document_type ?? '')
    if (d.related_invoice_id || (!DOC_SALES.has(type) && !DOC_COSTS.has(type))) continue
    const net = d.ai_net_amount != null ? Number(d.ai_net_amount) : null
    const vat = d.ai_vat_amount != null ? Number(d.ai_vat_amount) : 0
    const isSale = DOC_SALES.has(type)
    const name = d.ai_invoice_number || d.original_file_name || d.file_name || 'dokument'
    items[`doc:${d.id}`] = {
      label: `Dokument ${name}${d.ai_contractor_name ? ` (${d.ai_contractor_name})` : ''}`,
      source: 'dokument',
      vat: round2(isSale ? vat : -vat),
      revenue: isSale && net != null ? round2(net) : 0,
      cost: !isSale && net != null ? round2(net) : 0,
      ...(net == null ? { unknown: true } : {}),
    }
  }

  const rule = incomeTaxRule((company as { tax_form?: string } | null)?.tax_form, (company as { ryczalt_rate?: number } | null)?.ryczalt_rate)
  const all = Object.values(items)
  const docVatOut = all.filter(i => i.source === 'dokument' && i.vat > 0).reduce((s, i) => s + i.vat, 0)
  const docVatIn = all.filter(i => i.source === 'dokument' && i.vat < 0).reduce((s, i) => s - i.vat, 0)
  const vatDue = round2(reg.taxDue + docVatOut)
  const vatDeductible = round2(reg.taxDeductible + docVatIn)
  const revenue = round2(all.reduce((s, i) => s + i.revenue, 0))
  const costs = round2(all.reduce((s, i) => s + i.cost, 0))
  const income = round2(revenue - costs)
  const warnings = [...reg.warnings]
  if (all.some(i => i.unknown)) warnings.push('Część dokumentów nie ma odczytanych kwot. Sprawdź je i wpisz kwoty ręcznie.')
  if (unbooked?.length) {
    const n = unbooked.length
    const net = round2(unbooked.reduce((a, r) => a + Number(r.net_pln ?? r.net_amount ?? 0), 0))
    const vat = round2(unbooked.reduce((a, r) => a + Number(r.vat_pln ?? r.vat_amount ?? 0), 0))
    const few = [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)
    const fmt = (v: number) => v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    warnings.push(`${n} ${n === 1 ? 'faktura zakupowa' : few ? 'faktury zakupowe' : 'faktur zakupowych'} z KSeF z tego miesiąca ${few ? 'czekają' : 'czeka'} na zaksięgowanie (netto ${fmt(net)} грн, VAT ${fmt(vat)} грн). Dopóki nie są oznaczone jako koszt w Fakturach z KSeF, nie liczą się do kosztów ani VAT naliczonego.`)
  }
  if (rule.note) warnings.push(rule.note)
  if ((company as { vat_payer?: boolean } | null)?.vat_payer === false) warnings.push('Firma nie jest czynnym podatnikiem VAT')

  return {
    totals: {
      vat_due: vatDue,
      vat_deductible: vatDeductible,
      vat_to_pay: round2(vatDue - vatDeductible),
      revenue,
      costs,
      income,
      income_tax: estimateIncomeTax(rule, revenue, income),
      income_tax_label: rule.label,
    },
    items,
    rule,
    warnings,
  }
}
