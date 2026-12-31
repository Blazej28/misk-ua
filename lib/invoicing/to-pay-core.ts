/**
 * Zakładka „Do zapłacenia” (/invoices/do-zaplacenia): faktury zakupu zlecone do zapłaty („Zleć do zapłaty”)
 * z gotowym kodem QR przelewu wg zasad НБУ. Czysta logika, bez bazy.
 */
import { HOME_CURRENCY } from '@/lib/country'
import { hasCompanyCodeLength } from '@/lib/country/ua/ids'
import { outsideKsef } from '@/lib/invoicing/misk-delivery-core'
import { nbuQrPayload, transferTitle, uaIban } from '@/lib/invoicing/payment-link'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { round2 } from '@/lib/utils'

/** Dlaczego nie ma kodu QR (każdy powód ma na ekranie zdanie, co zrobić). */
export type NoQrReason = 'loading' | 'no_account' | 'no_code' | 'currency' | 'foreign_account' | 'factor'

export interface ToPayRow {
  invoice_number?: string | null
  ksef_number?: string | null
  origin?: string | null
  seller_name?: string | null
  seller_nip?: string | null
  gross_amount?: number | string | null
  paid_amount?: number | string | null
  currency?: string | null
  xml_content?: string | null
}

export interface ToPayTransfer {
  remaining: number
  /** Numer KSeF do tytułu przelewu; null dla faktury spoza KSeF (zdjęcie, dostarczona z MiSK) */
  ksef: string | null
  account: string | null
  /** Faktura podaje więcej niż jeden rachunek (kod używa pierwszego ukraińskiego) */
  manyAccounts: boolean
  qr: string | null
  noQr: NoQrReason | null
  lines: string[]
}

/** Lista „Do zapłacenia” tylko dla faktur, które naprawdę są do zapłaty. */
export function isToPay(r: {
  payment_status?: string | null
  review_status?: string | null
  approval_status?: string | null
  not_mine_at?: string | null
  private_status?: string | null
}): boolean {
  return (
    !['paid', 'transfer_ordered'].includes(r.payment_status ?? 'unpaid') &&
    !['rejected', 'hidden'].includes(r.review_status ?? '') &&
    r.approval_status !== 'rejected' &&
    !r.not_mine_at &&
    !r.private_status
  )
}

/** Najpilniejsze na górze; bez terminu na końcu, przy tym samym terminie najpierw starsza faktura. */
export function byDueDate(
  a: { due_date: string | null; issue_date: string | null },
  b: { due_date: string | null; issue_date: string | null },
): number {
  const k = (r: typeof a) => `${r.due_date ?? '9999-99-99'}|${r.issue_date ?? ''}`
  return k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0
}

/** Rachunek faktora (FA: RachunekBankowyFaktora): pieniądze idą do firmy faktoringowej, nie do sprzedawcy. */
const factorAccount = (xml: string) =>
  xml.match(/<(?:\w+:)?RachunekBankowyFaktora>[\s\S]*?<(?:\w+:)?NrRB>([^<]+)</)?.[1]?.replace(/\s/g, '') ?? null

export function transferFor(r: ToPayRow): ToPayTransfer {
  const remaining = round2(Math.max(0, (Number(r.gross_amount) || 0) - (Number(r.paid_amount) || 0)))
  const currency = r.currency || HOME_CURRENCY
  const out: ToPayTransfer = {
    remaining,
    ksef: outsideKsef(r.origin) ? null : r.ksef_number || null,
    account: null,
    manyAccounts: false,
    qr: null,
    noQr: null,
    lines: [],
  }
  // Bez pliku faktury nie znamy rachunku – kodu nie zgadujemy
  if (!r.xml_content) return { ...out, noQr: 'loading' }
  let fa: ReturnType<typeof parseFaXml>
  try {
    fa = parseFaXml(r.xml_content)
  } catch {
    return { ...out, noQr: 'no_account' }
  }
  out.lines = fa.lines
    .filter(l => !l.before)
    .map(l => l.name)
    .filter(Boolean)
    .slice(0, 4)
  const factor = factorAccount(r.xml_content)
  const accounts = [
    ...new Set((fa.payment?.accounts ?? []).map(a => (a.number ?? '').replace(/\s/g, '')).filter(Boolean)),
  ]
  const iban = accounts.find(a => uaIban(a))
  out.account = factor ?? iban ?? accounts[0] ?? null
  out.manyAccounts = !factor && accounts.length > 1
  if (factor) return { ...out, noQr: 'factor' }
  if (!out.account) return { ...out, noQr: 'no_account' }
  if (currency !== HOME_CURRENCY) return { ...out, noQr: 'currency' }
  if (!iban) return { ...out, noQr: 'foreign_account' }
  // Kod wg zasad НБУ musi mieć kod odbiorcy (ЄДРПОУ / РНОКПП)
  if (!hasCompanyCodeLength(r.seller_nip)) return { ...out, noQr: 'no_code' }
  out.qr = nbuQrPayload({
    currency,
    gross_total: remaining,
    bank_account: iban,
    number: r.invoice_number,
    ksef_number: out.ksef,
    seller: { name: r.seller_name ?? '', nip: r.seller_nip ?? '' },
  })
  return out.qr ? out : { ...out, noQr: 'no_code' }
}

export interface CopyField {
  key: 'name' | 'account' | 'code' | 'amount' | 'title'
  label: string
  /** Tekst do schowka: konto bez spacji, kwota z przecinkiem i bez waluty (tak przyjmują formularze banków) */
  value: string
}

/** Pola przelewu do skopiowania, w kolejności formularza w ukraińskim banku. */
export function copyFields(
  r: ToPayRow,
  t: Pick<ToPayTransfer, 'remaining' | 'ksef' | 'account' | 'noQr'>,
): CopyField[] {
  const currency = r.currency || HOME_CURRENCY
  const out: CopyField[] = []
  const add = (key: CopyField['key'], label: string, value: string | null | undefined) => {
    if (value) out.push({ key, label, value })
  }
  // Przy faktoringu odbiorcą jest faktor (jego nazwa jest na fakturze), a nie sprzedawca
  if (t.noQr !== 'factor') {
    add('name', 'Отримувач', r.seller_name)
    add('code', 'Код ЄДРПОУ / РНОКПП', String(r.seller_nip ?? ''))
  }
  add('account', 'Рахунок (IBAN)', t.account)
  add('amount', currency === HOME_CURRENCY ? 'Сума' : `Сума (${currency})`, t.remaining.toFixed(2).replace('.', ','))
  add('title', 'Призначення платежу', transferTitle({ number: r.invoice_number, ksef_number: t.ksef }))
  return out
}
