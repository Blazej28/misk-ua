import { isCorrectionKind } from './kinds'
/**
 * Faktury między firmami w MiSK – czyste funkcje (bez bazy), testy w tests/misk-delivery.test.ts.
 *
 * Firma A wystawia w aplikacji fakturę sprzedaży, a nabywca (po NIP) to firma B, która też używa MiSK:
 * faktura od razu trafia do Zakupów firmy B (wiersz ksef_imported_invoices, origin 'misk'), tak jak faktura z KSeF –
 * także gdy A nie wysyła faktur do KSeF. Numer techniczny „MISK-<id faktury sprzedaży>” odróżnia ją od numeru KSeF.
 */

export const MISK_KSEF_PREFIX = 'MISK-'
export const miskKsefNumber = (salesInvoiceId: string) => `${MISK_KSEF_PREFIX}${salesInvoiceId}`
export const isMiskKsefNumber = (n: string | null | undefined) => !!n && n.startsWith(MISK_KSEF_PREFIX)

/** Faktura zakupu spoza KSeF (zdjęcie / e-mail albo dostarczona z MiSK): bez numeru KSeF w rejestrach i widokach. */
export const outsideKsef = (origin: string | null | undefined) => origin === 'photo' || origin === 'misk'

const digits = (v: string | null | undefined) => String(v ?? '').replace(/\D/g, '')

/** PL: identyfikator nabywcy = NIP (10 cyfr). Nabywca z UE / zagraniczny / osoba prywatna – brak dostarczenia. */
export function buyerIdentifiers(inv: {
  buyer_id_type?: string | null
  buyer_nip?: string | null
  buyer_tax_id?: string | null
}): string[] {
  if (inv.buyer_id_type === 'EU') return []
  const ok = (v: string) => v.length === 8 || v.length === 10
  return [...new Set([digits(inv.buyer_tax_id), digits(inv.buyer_nip)].filter(ok))]
}

/** PL: identyfikatory firmy z kartoteki – NIP. */
export function companyIdentifiers(c: { nip?: string | null; regon?: string | null }): string[] {
  const ok = (v: string) => v.length === 8 || v.length === 10
  return [...new Set([digits(c.nip), digits(c.regon)].filter(ok))]
}

export interface SalesForDelivery {
  id: string
  company_id: string
  kind: string | null
  status: string
  number: string | null
  issue_date: string | null
  sale_date: string | null
  due_date: string | null
  currency: string | null
  net_total: number | string | null
  vat_total: number | string | null
  gross_total: number | string | null
  payment_status: string | null
  paid_amount?: number | string | null
  paid_at?: string | null
  buyer_id_type?: string | null
  buyer_nip?: string | null
  buyer_name?: string | null
  seller?: { name?: string | null; nip?: string | null } | null
  corrected_number?: string | null
}

/** Do dostarczenia: wystawiona (albo zapłacona) faktura z numerem; proforma nie jest fakturą. */
export function isDeliverable(inv: Pick<SalesForDelivery, 'status' | 'kind' | 'number'>): boolean {
  return (inv.status === 'issued' || inv.status === 'paid') && inv.kind !== 'PRO' && !!inv.number
}

const n = (v: unknown) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)

/** Dane faktury do wiersza Zakupów firmy B (bez kolumn opisu, płatności i księgowania – te należą do B). */
export function purchaseData(
  inv: SalesForDelivery,
  sellerName: string,
  sellerNip: string | null,
  buyer: { name: string; nip: string | null },
) {
  return {
    invoice_number: String(inv.number),
    issue_date: inv.issue_date,
    sale_date: inv.sale_date ?? null,
    seller_nip: sellerNip ? digits(sellerNip) || sellerNip : null,
    seller_name: sellerName,
    buyer_nip: buyer.nip,
    buyer_name: buyer.name || inv.buyer_name || null,
    net_amount: n(inv.net_total),
    vat_amount: n(inv.vat_total),
    gross_amount: n(inv.gross_total),
    currency: inv.currency || 'UAH',
    invoice_type: isCorrectionKind(inv.kind) ? 'KOR' : inv.kind || 'VAT',
    form_code: 'FA',
    due_date: inv.due_date ?? null,
  }
}

/** Faktura zapłacona przy wystawieniu (sprzedawca dostał pieniądze) – u nabywcy też zapłacona. */
export function paidOnIssue(inv: Pick<SalesForDelivery, 'status' | 'payment_status'>): boolean {
  return inv.status === 'paid' || inv.payment_status === 'paid'
}

export interface PurchaseState {
  booking_type?: string | null
  payment_status?: string | null
  review_status?: string | null
  photo_review_status?: string | null
  origin?: string | null
}

/** Nabywca jeszcze nic z fakturą nie zrobił (nie zapłacona, nie zaksięgowana, nie zaakceptowana) – wolno ją zmienić / usunąć. */
export function untouched(row: PurchaseState, payments: number): boolean {
  return (
    row.origin === 'misk' &&
    (row.booking_type ?? 'none') === 'none' &&
    (row.payment_status ?? 'unpaid') === 'unpaid' &&
    payments === 0 &&
    (row.review_status ?? 'new') === 'new'
  )
}

export interface SalesItemForDelivery {
  name: string | null
  unit: string | null
  quantity: number | string | null
  vat_rate: string | null
  net: number | string | null
  vat: number | string | null
  gross: number | string | null
  is_before?: boolean | null
}

/**
 * Odczyt faktury (format faktur zakupu ze zdjęć / eFaktúry) z faktury sprzedaży – do XML-a podglądu w Zakupach nabywcy,
 * gdy nie ma pełnego XML-a FA(3). Korekta: jedna pozycja z różnicą (kwoty z nagłówka).
 */
export function readingFromSales(
  inv: SalesForDelivery & { bank_account?: string | null },
  items: SalesItemForDelivery[],
  o: {
    sellerName: string
    sellerNip: string | null
    buyerName: string
    buyerNip: string | null
    correctionLine: (nr: string | null) => string
    accountLabel: string
  },
) {
  const after = items.filter(i => !i.is_before)
  const rate = (r: string | null | undefined) =>
    String(r ?? '')
      .replace('%', '')
      .trim() || 'zw'
  const line = (name: string, unit: string, q: number, r: string, net: number, vat: number, gross: number) => ({
    name,
    unit,
    quantity: q,
    rate: r,
    net,
    vat,
    gross,
    unitNet: q ? Math.round((net / q) * 100) / 100 : net,
    unitGross: q ? Math.round((gross / q) * 100) / 100 : gross,
  })
  const lines =
    isCorrectionKind(inv.kind) || !after.length
      ? [
          line(
            isCorrectionKind(inv.kind) ? o.correctionLine(inv.corrected_number ?? null) : String(inv.number),
            'шт.',
            1,
            rate(after[0]?.vat_rate),
            n(inv.net_total),
            n(inv.vat_total),
            n(inv.gross_total),
          ),
        ]
      : after.map(i =>
          line(
            String(i.name ?? '—'),
            String(i.unit ?? 'шт.'),
            n(i.quantity) || 1,
            rate(i.vat_rate),
            n(i.net),
            n(i.vat),
            n(i.gross),
          ),
        )
  const paid = paidOnIssue(inv)
  return {
    isPurchase: true,
    kind: 'invoice' as const,
    number: inv.number,
    issueDate: inv.issue_date,
    saleDate: inv.sale_date ?? null,
    dueDate: paid ? null : (inv.due_date ?? null),
    sellerName: o.sellerName,
    sellerNip: o.sellerNip ? digits(o.sellerNip) || o.sellerNip : null,
    sellerAddress: null,
    buyerName: o.buyerName,
    buyerNip: o.buyerNip,
    paymentMethod: 'transfer' as const,
    paid,
    paidDate: paid ? (inv.paid_at ?? inv.issue_date) : null,
    lines,
    net: n(inv.net_total),
    vat: n(inv.vat_total),
    gross: n(inv.gross_total),
    currency: inv.currency || 'UAH',
    summary: inv.bank_account ? `${o.accountLabel}: ${inv.bank_account}` : null,
    category: null,
    project: null,
    projectReason: null,
    confidence: 1,
    note: null,
  }
}
