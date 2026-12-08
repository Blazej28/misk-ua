/**
 * Link do płatności na fakturze sprzedaży (bez bramki płatności):
 * strona /f/[token]/zaplac z danymi do przelewu i kodem QR w standardzie ZBP
 * (polskie aplikacje bankowe: „Płatność kodem QR” / „Skanuj i zapłać” wypełniają przelew same).
 */

export interface PaymentInvoice {
  kind?: string | null
  status?: string | null
  number?: string | null
  ksef_number?: string | null
  currency?: string | null
  gross_total?: number | string | null
  paid_amount?: number | string | null
  payment_status?: string | null
  bank_account?: string | null
  payment_link?: boolean | null
  seller?: { name?: string; nip?: string } | null
}

const round2 = (v: number) => Math.round(v * 100) / 100

/** Kwota pozostała do zapłaty (0 dla zapłaconej). */
export function amountDue(inv: PaymentInvoice): number {
  if (inv.payment_status === 'paid') return 0
  return Math.max(0, round2(Number(inv.gross_total ?? 0) - Number(inv.paid_amount ?? 0)))
}

/** Czy na fakturze pokazać link „Zapłać” (zaznaczone przy wystawianiu, jest konto i jest co płacić). */
export function showPaymentLink(inv: PaymentInvoice): boolean {
  return !!inv.payment_link && inv.status === 'issued' && inv.kind !== 'KOR' && !!inv.bank_account && amountDue(inv) > 0
}

export function paymentPageUrl(base: string, token: string): string {
  return `${base.replace(/\/$/, '')}/f/${encodeURIComponent(token)}/zaplac`
}

/** Tytuł przelewu: numer faktury, a gdy faktura jest w KSeF także jej numer KSeF. */
export function transferTitle(inv: PaymentInvoice): string {
  const base = `Рахунок ${inv.number ?? ''}`.trim()
  return inv.ksef_number ? `${base}, KSeF ${inv.ksef_number}` : base
}

/** Polski rachunek (26 cyfr) z numeru konta zapisanego na fakturze; inny (zagraniczny IBAN) → null. */
export function polishAccountDigits(account: string | null | undefined): string | null {
  const a = String(account ?? '').replace(/\s+/g, '').toUpperCase()
  const digits = a.startsWith('PL') ? a.slice(2) : a
  return /^\d{26}$/.test(digits) ? digits : null
}

const clean = (s: string, max: number) =>
  s
    .replace(/[|\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim()

/**
 * Treść kodu QR do przelewu wg rekomendacji Związku Banków Polskich:
 * NIP|PL|rachunek|kwota w groszach (6 cyfr)|odbiorca (≤20)|tytuł (≤32)|||
 * Tylko złotówki i polski rachunek; kwoty ponad 9 999,99 zł nie mieszczą się w standardzie –
 * wtedy pole kwoty jest puste i klient wpisuje ją sam (kwota jest na stronie obok kodu).
 */
export function zbpQrPayload(inv: PaymentInvoice): string | null {
  if ((inv.currency ?? 'PLN') !== 'PLN') return null
  const account = polishAccountDigits(inv.bank_account)
  if (!account) return null
  const grosze = Math.round(amountDue(inv) * 100)
  const amount = grosze > 0 && grosze <= 999_999 ? String(grosze).padStart(6, '0') : ''
  const nip = String(inv.seller?.nip ?? '').replace(/\D/g, '')
  const name = clean(inv.seller?.name ?? '', 20)
  const title = clean(`Faktura ${inv.number ?? ''}`, 32)
  return [/^\d{10}$/.test(nip) ? nip : '', 'PL', account, amount, name, title, '', '', ''].join('|')
}

/** Klucz zapamiętanego wyboru „Dodaj link do płatności” (osobno dla każdej firmy). */
export const paymentLinkPrefKey = (companyId: string) => `misk.invoice.payment_link.${companyId}`
