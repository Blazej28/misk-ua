import type { SalesInvoice, SalesInvoiceItem } from '@/components/invoicing/api'
import { ksefRateToCode, splitAddress } from '@/lib/invoicing/ksef-copy'
import { getVatRate } from '@/lib/invoicing/vat'
import type { FaInvoice } from './fa-xml'
import { round2 } from '@/lib/utils'

/**
 * Faktura z KSeF (sprzedaż wystawiona poza aplikacją albo zakup) w kształcie faktury z aplikacji,
 * żeby podgląd, druk i „Pobierz PDF” rysował ją ten sam szablon co nasze faktury
 * (components/invoicing/invoice-preview.tsx), z kodem QR KSeF – zamiast uproszczonej wizualizacji XML.
 */
export interface FaPreviewMeta {
  id: string
  company_id: string
  ksef_number?: string | null
  invoice_number?: string | null
  issue_date?: string | null
  due_date?: string | null
  payment_status?: string | null
  paid_amount?: number | string | null
  /** Link weryfikacyjny KSeF (kod QR) – brak dla faktur ze zdjęcia */
  ksef_qr_url?: string | null
  seller_logo?: string | null
}

const METHODS: Record<string, string> = {
  przelew: 'transfer',
  gotówka: 'cash',
  karta: 'card',
  kompensata: 'compensation',
}

/** Pusta wartość to brak kwoty (null), a nie zero – inaczej VAT pozycji bez P_11A wychodził ujemny. */
const num = (v?: string | number | null) => {
  const t = String(v ?? '')
    .replace(/\s/g, '')
    .replace(',', '.')
  const x = Number(t)
  return t && Number.isFinite(x) ? x : null
}

export function faToPreview(fa: FaInvoice, meta: FaPreviewMeta): { invoice: SalesInvoice; items: SalesInvoiceItem[] } {
  const rawKind = (fa.kind ?? 'VAT').toUpperCase()
  const kind = rawKind.startsWith('KOR') ? 'KOR' : ['ZAL', 'ROZ', 'UPR'].includes(rawKind) ? rawKind : 'VAT'
  const margin = fa.vatRows.some(r => r.rate === 'marża')
  const calcFrom: 'net' | 'gross' = fa.lines.length && fa.lines.every(l => !l.unitNet && !l.net) ? 'gross' : 'net'

  const items: SalesInvoiceItem[] = fa.lines.map((l, i) => {
    const code = ksefRateToCode(l.rate, margin)
    const pct = getVatRate(code).percent ?? 0
    let net = num(l.net)
    let gross = num(l.gross)
    if (net == null && gross != null) net = round2(gross / (1 + pct / 100))
    if (gross == null && net != null) gross = round2(net * (1 + pct / 100))
    const qty = num(l.qty) ?? 1
    const price =
      num(calcFrom === 'gross' ? l.unitGross : l.unitNet) ??
      num(l.unitNet ?? l.unitGross) ??
      (qty ? round2((calcFrom === 'gross' ? (gross ?? 0) : (net ?? 0)) / qty) : 0)
    return {
      id: `fa-${i}`,
      position: i + 1,
      is_before: !!l.before,
      name: l.name,
      unit: l.unit ?? '',
      quantity: qty,
      unit_price: price,
      discount_pct: 0,
      vat_rate: code,
      net: net ?? 0,
      vat: net != null && gross != null ? round2(gross - net) : 0,
      gross: gross ?? 0,
      pkwiu: null,
      gtu: null,
    } as unknown as SalesInvoiceItem
  })

  // Podsumowanie wg stawek z XML (P_13/P_14), te same kody stawek co w aplikacji
  const byRate = new Map<string, { rate: string; net: number; vat: number; gross: number }>()
  for (const r of fa.vatRows) {
    const code = ksefRateToCode(r.rate, margin)
    const row = byRate.get(code) ?? { rate: code, net: 0, vat: 0, gross: 0 }
    row.net = round2(row.net + r.net)
    row.vat = round2(row.vat + r.vat)
    row.gross = round2(row.net + row.vat)
    byRate.set(code, row)
  }
  const vatRows = [...byRate.values()]
  const netTotal = round2(vatRows.reduce((s, r) => s + r.net, 0))
  const vatTotal = round2(vatRows.reduce((s, r) => s + r.vat, 0))
  const grossTotal = fa.totalGross ?? round2(netTotal + vatTotal)

  const sellerAdr = splitAddress(fa.seller.address1, fa.seller.address2)
  const buyerAdr = splitAddress(fa.buyer.address1, fa.buyer.address2)
  const buyerNip = (fa.buyer.nip ?? '').replace(/\D/g, '')
  const method = (fa.payment?.method ?? '').toLowerCase()
  const paidAmount =
    num(meta.paid_amount) ??
    (fa.payment?.paid ? grossTotal : (fa.payment?.partial ?? []).reduce((s, p) => s + p.amount, 0))
  const paymentStatus = meta.payment_status ?? (fa.payment?.paid ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid')
  const notes = [...fa.notes, fa.footer, fa.wz.length ? `WZ: ${fa.wz.join(', ')}` : undefined]
    .filter(Boolean)
    .join('\n')

  const invoice = {
    id: meta.id,
    company_id: meta.company_id,
    kind,
    status: 'issued',
    number: fa.number ?? meta.invoice_number ?? null,
    issue_date: fa.issueDate ?? meta.issue_date ?? null,
    sale_date: fa.saleDate ?? fa.salePeriod?.to ?? null,
    due_date: fa.payment?.dueDates[0] ?? meta.due_date ?? null,
    place_of_issue: fa.issuePlace ?? null,
    currency: fa.currency || 'PLN',
    calc_from: calcFrom,
    seller: {
      name: fa.seller.name,
      nip: fa.seller.nip,
      address: sellerAdr.address ?? undefined,
      postal_code: sellerAdr.postal_code ?? undefined,
      city: sellerAdr.city ?? undefined,
      country: fa.seller.country,
      email: fa.seller.email ?? null,
      phone: fa.seller.phone ?? null,
      bdo: fa.registries?.bdo ?? null,
    },
    buyer_name: fa.buyer.name ?? null,
    buyer_id_type: buyerNip.length === 10 ? 'NIP' : fa.buyer.idOther ? 'OTHER' : 'NONE',
    buyer_nip: buyerNip.length === 10 ? buyerNip : null,
    buyer_tax_id: buyerNip.length === 10 ? null : (fa.buyer.idOther ?? null),
    buyer_eu_code: null,
    buyer_address: buyerAdr.address,
    buyer_postal_code: buyerAdr.postal_code,
    buyer_city: buyerAdr.city,
    buyer_country: fa.buyer.country || 'PL',
    buyer_email: fa.buyer.email ?? null,
    third_parties: [],
    payment_method: METHODS[method] ?? (method ? 'other' : 'transfer'),
    bank_account: fa.payment?.accounts[0]?.number ?? null,
    bank_account_id: null,
    payment_status: paymentStatus,
    paid_amount: paidAmount,
    net_total: netTotal,
    vat_total: vatTotal,
    gross_total: grossTotal,
    vat_total_pln: null,
    vat_breakdown: vatRows,
    exchange_rate: null,
    exchange_rate_date: null,
    exchange_rate_table: null,
    exemption_type: null,
    exemption_basis: null,
    split_payment: false,
    reverse_charge: false,
    cash_method: false,
    notes: notes || null,
    corrected_number: fa.correction?.originalNumbers.join(', ') || null,
    corrected_issue_date: null,
    corrected_ksef_number: null,
    correction_type: null,
    correction_reason: fa.correction?.reason ?? null,
    ksef_status: meta.ksef_qr_url ? 'accepted' : 'not_sent',
    ksef_number: meta.ksef_qr_url ? (meta.ksef_number ?? null) : null,
    ksef_qr_url: meta.ksef_qr_url ?? null,
    ksef_sent_at: null,
    ksef_accepted_at: null,
    seller_logo: meta.seller_logo ?? null,
    payment_url: null,
    doc_language: null,
  } as unknown as SalesInvoice
  return { invoice, items }
}
