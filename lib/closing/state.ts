import { APP_LOCALE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildVatRegister, monthBounds, type TaxDateBasis } from '@/lib/jpk/vat-register'
import { round2 } from '@/lib/jpk/fa-summary'
import { loadBadDebts } from '@/lib/vat/bad-debts-server'
import { badDebtWarnings } from '@/lib/vat/bad-debts'
import { loadPayrollCosts } from '@/lib/hr/payroll-cost'
import { loadAssets, monthlyDepreciation } from '@/lib/assets/server'
import { advancesValue } from '@/lib/invoicing/advances-core'
import { missingDeliveryRateText, paidOrders } from '@/lib/invoicing/delivered-orders'
import { ksefHasSaleDate } from '@/lib/invoicing/sale-date-column'
import { incomeTaxRule, estimateIncomeTax, type IncomeTaxRule } from './tax'
import { monthlyAdvances } from './tax-dates'
import { loadIncomeYear } from './income-year'
import { taxCost } from './tax-cost'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { receiptsWaitingText, receiptWaits, restoredDocuments } from '@/lib/kpir/receipt'

/**
 * Stan miesiąca firmy z punktu widzenia rozliczenia: VAT, przychód, koszty, dochód
 * i lista dokumentów (pozycje), które na to wpływają. Służy do zamknięcia miesiąca
 * i do wykrywania zmian po zamknięciu.
 */

const SALES_NET = ['K_10', 'K_11', 'K_13', 'K_15', 'K_17', 'K_19', 'K_21', 'K_22']
/** Komplet pól VAT należnego (jak reg.taxDue): także WNT, import usług i samonaliczenie krajowe */
const SALES_VAT = ['K_16', 'K_18', 'K_20', 'K_24', 'K_26', 'K_28', 'K_30', 'K_32', 'K_33', 'K_34']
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
  /**
   * Kwoty z samego dokumentu, gdy podatkowo liczy się inaczej (zaliczka, środek trwały, samochód mieszany). Miesiące
   * zamknięte wcześniej mają zapisane te kwoty – porównanie po nich poznaje, że dokument się nie zmienił.
   */
  doc?: { vat?: number; revenue?: number; cost?: number }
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
  /** koszty miesiąca spoza listy dokumentów: amortyzacja z ewidencji i listy płac (zawarte w `costs`) */
  other_costs?: { depreciation: number; payroll: number }
  /** CIT narastająco: dochód od początku roku i zaliczki za wcześniejsze miesiące */
  cit_ytd?: { income: number; tax: number; paid_before: number }
}

export interface MonthState {
  totals: MonthTotals
  items: Record<string, MonthItem>
  rule: IncomeTaxRule
  warnings: string[]
}

/** Dane zapytania albo wyjątek – bez tego awaria bazy wyglądała jak brak dokumentów. */
function must<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

/** Wiersze o podanych identyfikatorach jako mapa po id. */
async function byId(
  ids: string[],
  query: (part: string[]) => PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>,
) {
  if (!ids.length) return new Map<string, Record<string, unknown>>()
  const rows = must(await rowsIn(ids, query)) ?? []
  return new Map(rows.map(r => [String(r.id), r]))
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
  const [companyRes, settingsRes] = await Promise.all([
    supabase.from('companies').select('tax_form, ryczalt_rate, vat_payer').eq('id', companyId).maybeSingle(),
    supabase.from('invoice_settings').select('jpk_tax_basis, jpk_period').eq('company_id', companyId).maybeSingle(),
  ])
  // Błąd odczytu to nie „pusty miesiąc”: bez kompletu danych wyniku nie liczymy i nie zamykamy
  const company = must(companyRes)
  const settings = must(settingsRes)
  const basis: TaxDateBasis =
    (settings as { jpk_tax_basis?: string } | null)?.jpk_tax_basis === 'issue' ? 'issue' : 'sale'
  const reg = await buildVatRegister(companyId, p.year, p.m, basis)
  const vatPayer = (company as { vat_payer?: boolean | null } | null)?.vat_payer !== false
  const items: Record<string, MonthItem> = {}
  const [saleKinds, purchaseRows] = await Promise.all([
    byId(
      reg.sales.filter(r => r.source === 'app').map(r => r.id),
      ids =>
        supabase
          .from('sales_invoices')
          .select('id, kind, currency, exchange_rate, advance_invoices')
          .in('id', ids)
          .limit(ids.length),
    ),
    byId(
      reg.purchases.filter(r => r.source !== 'zd').map(r => r.id),
      ids =>
        supabase
          .from('ksef_imported_invoices')
          .select('id, kpir_category, vat_deduction, car_split, net_amount, net_pln, vat_amount, vat_pln')
          .in('id', ids)
          .limit(ids.length),
    ),
  ])

  // Samonaliczenie VAT ma w ewidencji sprzedaży ten sam numer co zakup: osobny klucz, żeby zakup go nie nadpisał
  const purchaseIds = new Set(reg.purchases.filter(r => r.source !== 'zd').map(r => r.id))
  for (const r of [...reg.sales, ...reg.purchases]) {
    if (r.source !== 'zd') continue
    // Korekta złych długów zmienia tylko VAT: przychód i koszt zostają przy fakturze
    items[`zd:${r.id}`] = {
      label: `${r.warnings[0]} – ${r.doc_number || 'bez numeru'} (${r.counterparty_name})`,
      source: 'faktura',
      vat: vatPayer ? round2(sum(r.k, SALES_VAT) - sum(r.k, ['K_46', 'K_47'])) : 0,
      revenue: 0,
      cost: 0,
    }
  }
  const purchases = reg.purchases.filter(r => r.source !== 'zd')
  for (const r of reg.sales) {
    if (r.source === 'zd') continue
    const selfCharge = r.source === 'ksef' && purchaseIds.has(r.id)
    const inv = r.source === 'app' ? saleKinds.get(r.id) : undefined
    const docRevenue = round2(sum(r.k, SALES_NET))
    // Zaliczka nie jest przychodem; całe zamówienie jest nim przy fakturze końcowej
    const revenue =
      inv?.kind === 'ZAL' || inv?.kind === 'KOR_ZAL'
        ? 0
        : inv?.kind === 'ROZ'
          ? round2(
              docRevenue +
                advancesValue(inv.advance_invoices, vatPayer) *
                  (inv.currency && inv.currency !== 'UAH' ? Number(inv.exchange_rate) || 0 : 1),
            )
          : docRevenue
    items[selfCharge ? `rc:${r.id}` : `${r.source}:${r.id}`] = {
      label: `${selfCharge ? 'VAT należny od zakupu' : 'Sprzedaż'} ${r.doc_number || 'bez numeru'} (${r.counterparty_name})`,
      source: r.source === 'app' ? 'faktura' : 'ksef',
      vat: round2(sum(r.k, SALES_VAT)),
      revenue,
      cost: 0,
      ...(revenue !== docRevenue ? { doc: { revenue: docRevenue } } : {}),
    }
  }
  // Zamówienia opłacone zaliczkami bez faktury końcowej: przychód w dniu wydania, VAT był przy zaliczkach
  const delivered = (await paidOrders(companyId, vatPayer)).filter(x => x.date?.slice(0, 7) === month)
  for (const x of delivered) {
    if (x.revenuePln == null) continue
    items[`wydanie:${x.id}`] = {
      label: `Wydanie towaru, zaliczki ${x.numbers} (${x.buyer.buyer_name})`,
      source: 'faktura',
      vat: 0,
      revenue: x.revenuePln,
      cost: 0,
    }
  }
  for (const r of purchases) {
    const p = purchaseRows.get(r.id)
    const docCost = round2(sum(r.k, PURCHASE_NET))
    const cost = p
      ? taxCost(
          {
            // W rejestrze VAT podzielonej faktury są tylko części z odliczeniem, a kosztem jest całość
            net: p.car_split ? Number(p.net_pln ?? p.net_amount ?? 0) : docCost,
            vat: Number(p.vat_pln ?? p.vat_amount ?? 0),
            split: p.car_split,
            category: p.kpir_category as string | null,
            deduction: p.vat_deduction as string | null,
          },
          vatPayer,
        )
      : docCost
    const docVat = -round2(sum(r.k, PURCHASE_VAT))
    // Zwolniony z VAT nie odlicza podatku – jest on częścią kosztu
    const vat = vatPayer ? docVat : 0
    items[`ksef:${r.id}`] = {
      label: `Zakup ${r.doc_number || 'bez numeru'} (${r.counterparty_name})`,
      source: 'ksef',
      vat,
      revenue: 0,
      cost,
      ...(cost !== docCost || vat !== docVat ? { doc: { cost: docCost, vat: docVat } } : {}),
    }
  }

  // Koszty z KSeF bez odliczenia VAT nie trafiają do rejestru VAT, ale są kosztem
  const { from, to } = monthBounds(p.year, p.m)
  const noVatCosts =
    must(
      await allRows(
        supabase
          .from('ksef_imported_invoices')
          .select(
            'id, invoice_number, ksef_number, seller_name, net_amount, net_pln, vat_amount, vat_pln, kpir_category, vat_deduction, car_split',
          )
          .eq('company_id', companyId)
          .eq('subject_type', 'Subject2')
          .eq('booking_type', 'cost')
          .eq('vat_deduction', '0')
          .gte('booking_date', from)
          .lte('booking_date', to),
      ),
    ) ?? []
  for (const r of noVatCosts) {
    const docCost = round2(Number(r.net_pln ?? r.net_amount ?? 0))
    const cost = taxCost(
      {
        net: docCost,
        vat: Number(r.vat_pln ?? r.vat_amount ?? 0),
        category: r.kpir_category,
        deduction: r.vat_deduction,
        split: r.car_split,
      },
      vatPayer,
    )
    items[`ksef:${r.id}`] = {
      label: `Zakup ${r.invoice_number || r.ksef_number || 'bez numeru'} (${r.seller_name || 'BRAK'})`,
      source: 'ksef',
      vat: 0,
      revenue: 0,
      cost,
      ...(cost !== docCost ? { doc: { cost: docCost } } : {}),
    }
  }

  // Faktury zakupowe z KSeF z tego miesiąca, których nikt jeszcze nie zaksięgował: nie ma ich w kosztach ani w VAT naliczonym
  const unbooked =
    must(
      await allRows(
        supabase
          .from('ksef_imported_invoices')
          .select('net_amount, vat_amount, net_pln, vat_pln')
          .eq('company_id', companyId)
          .eq('subject_type', 'Subject2')
          .eq('booking_type', 'none')
          .eq('review_status', 'new')
          // Prywatne zakupy (do zwrotu firmie) nie czekają na zaksięgowanie
          .is('private_status', null)
          .gte('issue_date', from)
          .lte('issue_date', to),
      ),
    ) ?? []

  // Dokumenty dodane przez klienta albo księgową (faktury, paragony spoza KSeF)
  const docs =
    must(
      await allRows(
        supabase
          .from('documents')
          .select(
            'id, document_type, file_name, original_file_name, month, doc_date, related_invoice_id, ai_net_amount, ai_vat_amount, ai_gross_amount, ai_invoice_number, ai_contractor_name, amount',
          )
          .eq('company_id', companyId)
          // Zdjęcie faktury, która jest już w KSeF / w Fakturach sprzedaży, albo dubel – liczy się tylko raz
          .is('duplicate_of', null)
          .is('ksef_invoice_id', null)
          .is('sales_invoice_id', null)
          .or(`month.eq.${month},and(month.is.null,doc_date.gte.${from},doc_date.lte.${to})`),
      ),
    ) ?? []
  const restored = docs.some(d => d.document_type === 'receipt')
    ? await restoredDocuments(companyId)
    : new Set<string>()
  let waitingReceipts = 0
  for (const d of docs) {
    const type = String(d.document_type ?? '')
    if (d.related_invoice_id || (!DOC_SALES.has(type) && !DOC_COSTS.has(type))) continue
    const net = d.ai_net_amount != null ? Number(d.ai_net_amount) : null
    const vat = d.ai_vat_amount != null ? Number(d.ai_vat_amount) : 0
    const isSale = DOC_SALES.has(type)
    const docVat = round2(isSale ? vat : -vat)
    // Zwolniony z VAT: kosztem jest kwota brutto, a podatku nie odlicza
    // Paragon: VAT nie jest odliczany, a koszt czeka na decyzję (jak w KPiR)
    const receipt = type === 'receipt'
    const waits = receiptWaits(type, d.doc_date || `${month}-01`) && !restored.has(String(d.id))
    if (waits) waitingReceipts++
    const cost =
      isSale || net == null || waits
        ? 0
        : round2(vatPayer && !receipt ? net : d.ai_gross_amount != null ? Number(d.ai_gross_amount) : net + vat)
    const itemVat = (vatPayer && !receipt) || isSale ? docVat : 0
    const name = d.ai_invoice_number || d.original_file_name || d.file_name || 'dokument'
    items[`doc:${d.id}`] = {
      label: `Dokument ${name}${d.ai_contractor_name ? ` (${d.ai_contractor_name})` : ''}`,
      source: 'dokument',
      vat: itemVat,
      revenue: isSale && net != null ? round2(net) : 0,
      cost,
      ...(!isSale && net != null && (cost !== round2(net) || itemVat !== docVat)
        ? { doc: { cost: round2(net), vat: docVat } }
        : {}),
      ...(net == null ? { unknown: true } : {}),
    }
  }

  const rule = incomeTaxRule(
    (company as { tax_form?: string } | null)?.tax_form,
    (company as { ryczalt_rate?: number } | null)?.ryczalt_rate,
  )
  const all = Object.values(items)
  const docVatOut = all.filter(i => i.source === 'dokument' && i.vat > 0).reduce((s, i) => s + i.vat, 0)
  const docVatIn = all.filter(i => i.source === 'dokument' && i.vat < 0).reduce((s, i) => s - i.vat, 0)
  const vatDue = round2(reg.taxDue + docVatOut)
  const vatDeductible = vatPayer ? round2(reg.taxDeductible + docVatIn) : 0
  // Koszty bez dokumentu na liście: amortyzacja z ewidencji i listy płac wypłacone w miesiącu
  const [payroll, depreciation] = await Promise.all([
    loadPayrollCosts(companyId, from, to).then(l => round2(l.reduce((s, x) => s + x.amount, 0))),
    loadAssets(companyId).then(r => round2(monthlyDepreciation(r.assets, p.year)[p.m]?.taxCost ?? 0)),
  ])
  const revenue = round2(all.reduce((s, i) => s + i.revenue, 0))
  const costs = round2(all.reduce((s, i) => s + i.cost, 0) + payroll + depreciation)
  const income = round2(revenue - costs)
  const warnings = [...reg.warnings]
  const noRate = delivered.filter(x => x.revenuePln == null)
  if (noRate.length) warnings.push(missingDeliveryRateText(noRate))
  if (all.some(i => i.unknown))
    warnings.push('Część dokumentów nie ma odczytanych kwot. Sprawdź je i wpisz kwoty ręcznie.')
  if (waitingReceipts) warnings.push(receiptsWaitingText(waitingReceipts))
  if (unbooked.length) {
    const n = unbooked.length
    const net = round2(unbooked.reduce((a, r) => a + Number(r.net_pln ?? r.net_amount ?? 0), 0))
    const vat = round2(unbooked.reduce((a, r) => a + Number(r.vat_pln ?? r.vat_amount ?? 0), 0))
    const few = [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)
    const fmt = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    warnings.push(
      `${n} ${n === 1 ? 'faktura zakupowa' : few ? 'faktury zakupowe' : 'faktur zakupowych'} z KSeF z tego miesiąca ${few ? 'czekają' : 'czeka'} na zaksięgowanie (netto ${fmt(net)} грн, VAT ${fmt(vat)} грн). Dopóki nie są oznaczone jako koszt w Fakturach z KSeF, nie liczą się do kosztów ani VAT naliczonego.`,
    )
  }
  if (vatPayer) {
    const quarterly = (settings as { jpk_period?: string } | null)?.jpk_period === 'K'
    warnings.push(...badDebtWarnings(await loadBadDebts(companyId, month, { quarterly }), month))
  }
  if (rule.note) warnings.push(rule.note)
  if (!vatPayer) {
    warnings.push('Firma nie jest czynnym podatnikiem VAT')
    if (reg.taxDeductible)
      warnings.push(
        'VAT z zakupów nie jest odliczony, bo firma jest zwolniona z VAT – cała kwota brutto jest kosztem. Jeśli w tym miesiącu firma była jeszcze podatnikiem VAT, policz odliczenie ręcznie.',
      )
  }
  // CIT liczymy narastająco od stycznia (art. 25 ust. 1 ustawy o CIT): strata z wcześniejszych miesięcy zmniejsza zaliczkę
  const cit =
    rule.taxType === 'CIT' && rule.base === 'income'
      ? monthlyAdvances(
          rule,
          (
            await loadIncomeYear(companyId, month, {
              vatPayer,
              ksefSale: await ksefHasSaleDate(supabase),
              documents: true,
              bookedOnly: true,
              payroll: true,
            })
          ).figures,
        )[p.m - 1]
      : null

  return {
    totals: {
      vat_due: vatDue,
      vat_deductible: vatDeductible,
      vat_to_pay: round2(vatDue - vatDeductible),
      revenue,
      costs,
      income,
      income_tax: cit ? cit.advance : estimateIncomeTax(rule, revenue, income),
      income_tax_label: rule.label,
      ...(payroll || depreciation ? { other_costs: { depreciation, payroll } } : {}),
      ...(cit ? { cit_ytd: { income: cit.ytdIncome, tax: cit.ytdTax, paid_before: cit.paidBefore } } : {}),
    },
    items,
    rule,
    warnings,
  }
}
