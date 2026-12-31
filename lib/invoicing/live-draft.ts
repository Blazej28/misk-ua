import { DEFAULT_VAT_RATE } from '@/lib/country'
import { isHomeCurrency } from '@/lib/invoicing/home-currency'
import { calcInvoice, num, round2 } from './calc'
import { COMMON_VAT_RATES, getVatRate } from './vat'
import { customerNotes } from './internal-notes'
import type { SalesInvoice, SalesInvoiceItem } from '@/components/invoicing/api'

/**
 * Edycja szkicu faktury „na żywo” bezpośrednio na podglądzie A4 (bez przechodzenia do formularza).
 * Tylko zwykłe faktury (VAT, uproszczona, proforma): korekta ma pozycje „przed/po”,
 * zaliczkowa i końcowa liczą sumy z zaliczek – te zmienia się w pełnym formularzu („Edytuj”).
 */
export const LIVE_EDIT_KINDS = ['VAT', 'UPR', 'PRO'] as const

export function canLiveEdit(inv: Pick<SalesInvoice, 'status' | 'kind'>): boolean {
  return inv.status === 'draft' && (LIVE_EDIT_KINDS as readonly string[]).includes(inv.kind)
}

/** Pola nagłówka, które można zmienić na podglądzie. */
export const LIVE_FIELDS = ['issue_date', 'sale_date', 'due_date', 'place_of_issue', 'notes'] as const
export type LiveField = (typeof LIVE_FIELDS)[number]

/** Sumy faktury i pozycji przeliczone od razu po zmianie (tak samo jak przy zapisie na serwerze). */
export function recalcDraft(
  inv: SalesInvoice,
  items: SalesInvoiceItem[],
): { invoice: SalesInvoice; items: SalesInvoiceItem[] } {
  const rate = !isHomeCurrency(inv.currency) ? num(inv.exchange_rate as number | string | null) || null : null
  const c = calcInvoice(items, inv.calc_from === 'gross' ? 'gross' : 'net', rate)
  return {
    invoice: {
      ...inv,
      net_total: c.net_total,
      vat_total: c.vat_total,
      gross_total: c.gross_total,
      vat_total_pln: c.vat_total_pln,
      vat_breakdown: c.breakdown,
    } as SalesInvoice,
    items: items.map((it, i) => ({
      ...it,
      net: c.items[i]?.net ?? 0,
      vat: c.items[i]?.vat ?? 0,
      gross: c.items[i]?.gross ?? 0,
    })),
  }
}

/** Nowa pusta pozycja: j.m. i stawka jak w ostatniej pozycji faktury. */
export function emptyItem(last?: SalesInvoiceItem): SalesInvoiceItem {
  return {
    name: '',
    unit: last?.unit || 'szt.',
    quantity: 1,
    unit_price: 0,
    discount_pct: 0,
    vat_rate: last?.vat_rate || COMMON_VAT_RATES[0]?.code || DEFAULT_VAT_RATE,
  }
}

/** Wspólny początek nazw („Roboczogodziny – Jan”, „Roboczogodziny – Piotr” → „Roboczogodziny”). */
export function commonName(names: string[]): string {
  const clean = names.map(n => n.trim()).filter(Boolean)
  if (!clean.length) return ''
  if (clean.every(n => n === clean[0])) return clean[0]
  let prefix = clean[0]
  for (const n of clean.slice(1)) {
    let k = 0
    while (k < prefix.length && k < n.length && prefix[k].toLowerCase() === n[k].toLowerCase()) k++
    prefix = prefix.slice(0, k)
  }
  // Tylko całe słowa, bez końcowych separatorów („ – ”, „,”, „:”)
  const cut = prefix.length < clean[0].length ? prefix.replace(/\S*$/, '') : prefix
  const trimmed = cut.replace(/[\s\-–—,:;/(]+$/, '').trim()
  return trimmed.length >= 3 ? trimmed : clean.join(' + ')
}

const lineBase = (it: SalesInvoiceItem) =>
  round2(num(it.quantity) * num(it.unit_price) * (1 - Math.min(Math.max(num(it.discount_pct), 0), 100) / 100))

/**
 * Łączy zaznaczone pozycje w jedną (w miejscu pierwszej zaznaczonej).
 * Ta sama cena, j.m. i rabat → ilości się sumują; inaczej jedna pozycja „1 kpl.” z sumą wartości.
 * Pozycji z różnymi stawkami VAT nie da się połączyć (inny podatek).
 */
export function mergeItems(
  items: SalesInvoiceItem[],
  indexes: number[],
): { items: SalesInvoiceItem[] } | { error: string } {
  const idx = [...new Set(indexes)].filter(i => i >= 0 && i < items.length).sort((a, b) => a - b)
  if (idx.length < 2) return { error: 'Zaznacz co najmniej dwie pozycje do połączenia.' }
  const picked = idx.map(i => items[i])
  const rate = getVatRate(picked[0].vat_rate).code
  if (picked.some(it => getVatRate(it.vat_rate).code !== rate))
    return { error: 'Pozycje mają różne stawki VAT – połącz tylko pozycje z tą samą stawką.' }
  const name = commonName(picked.map(it => it.name))
  const first = picked[0]
  const samePrice = picked.every(
    it =>
      num(it.unit_price) === num(first.unit_price) &&
      (it.unit || '') === (first.unit || '') &&
      num(it.discount_pct) === num(first.discount_pct),
  )
  const merged: SalesInvoiceItem = samePrice
    ? {
        ...first,
        id: undefined,
        name,
        quantity: Math.round(picked.reduce((s, it) => s + num(it.quantity), 0) * 1e6) / 1e6,
      }
    : {
        ...first,
        id: undefined,
        product_id: null,
        name,
        unit: 'компл.',
        quantity: 1,
        unit_price: round2(picked.reduce((s, it) => s + lineBase(it), 0)),
        discount_pct: 0,
      }
  const rest = items.filter((_, i) => !idx.includes(i))
  rest.splice(idx[0], 0, merged)
  return { items: rest }
}

/** Uwagi po edycji: tekst dla nabywcy + wewnętrzne notatki aplikacji, które były w polu (nie znikają). */
export function editedNotes(original: string | null | undefined, edited: string): string | null {
  const orig = original ?? ''
  const internal = orig.replace(customerNotes(orig), '').trim()
  const out = [edited.trim(), internal].filter(Boolean).join('\n')
  return out || null
}

/** Treść zapisu szkicu (PATCH /api/invoicing/invoices/[id]/draft). */
export function draftPayload(inv: SalesInvoice, items: SalesInvoiceItem[]) {
  return {
    issue_date: inv.issue_date,
    sale_date: inv.sale_date || null,
    due_date: inv.due_date || null,
    place_of_issue: inv.place_of_issue || null,
    notes: inv.notes ?? null,
    items: items.map(it => ({
      product_id: it.product_id ?? null,
      name: it.name,
      pkwiu: it.pkwiu ?? null,
      gtu: it.gtu ?? null,
      unit: it.unit,
      quantity: it.quantity,
      unit_price: it.unit_price,
      discount_pct: it.discount_pct ?? 0,
      vat_rate: it.vat_rate,
    })),
  }
}
