/**
 * Link do płatności na fakturze sprzedaży (bez bramki płatności):
 * strona /f/[token]/zaplac z danymi do przelewu i kodem QR wg zasad НБУ
 * (aplikacje ukraińskich banków wypełniają przelew same).
 */

import { cleanUaTaxId, hasCompanyCodeLength } from '@/lib/country/ua/ids'
import { isHomeCurrency } from './home-currency'
import { cleanAccount, isValidAccount } from './validators'

import { round2 } from '@/lib/utils'
import { leftToPay } from './due'
import { isCorrectionKind } from './kinds'
import { todayInCountry } from '@/lib/today'

export interface PaymentInvoice {
  kind?: string | null
  status?: string | null
  number?: string | null
  ksef_number?: string | null
  currency?: string | null
  gross_total?: number | string | null
  corrections_total?: number | string | null
  paid_amount?: number | string | null
  payment_status?: string | null
  bank_account?: string | null
  payment_link?: boolean | null
  split_payment?: boolean | null
  vat_total?: number | string | null
  retention_amount?: number | string | null
  retention_due_date?: string | null
  seller?: { name?: string; nip?: string } | null
}

/** Kaucja, którą klient jeszcze zatrzymuje: do dnia jej zwrotu (bez daty – do rozliczenia faktury) nie prosimy o nią. */
export function retentionHeld(inv: PaymentInvoice, today = todayInCountry()): number {
  if (inv.payment_status === 'paid') return 0
  if (inv.retention_due_date && inv.retention_due_date <= today) return 0
  return round2(Math.min(Math.max(0, Number(inv.retention_amount) || 0), Math.max(0, leftToPay(inv))))
}

/** Kwota do zapłaty teraz: po korektach i wpłatach, bez zatrzymanej kaucji (0 dla zapłaconej). */
export function amountDue(inv: PaymentInvoice, today?: string): number {
  if (inv.payment_status === 'paid') return 0
  return round2(Math.max(0, leftToPay(inv)) - retentionHeld(inv, today))
}

/** Czy na fakturze pokazać link „Zapłać” (zaznaczone przy wystawianiu, jest konto i jest co płacić). */
export function showPaymentLink(inv: PaymentInvoice): boolean {
  return (
    !!inv.payment_link &&
    inv.status === 'issued' &&
    !isCorrectionKind(inv.kind) &&
    !!inv.bank_account &&
    amountDue(inv) > 0
  )
}

export function paymentPageUrl(base: string, token: string): string {
  return `${base.replace(/\/$/, '')}/f/${encodeURIComponent(token)}/zaplac`
}

/** Tytuł przelewu: numer faktury, a gdy faktura jest w KSeF także jej numer KSeF. */
export function transferTitle(inv: PaymentInvoice): string {
  const base = `Рахунок ${inv.number ?? ''}`.trim()
  return inv.ksef_number ? `${base}, KSeF ${inv.ksef_number}` : base
}

/** Ukraiński rachunek (IBAN: „UA” + 27 cyfr, suma kontrolna) z numeru zapisanego na fakturze; inny → null. */
export function uaIban(account: string | null | undefined): string | null {
  const a = cleanAccount(account)
  return /^UA\d{27}$/.test(a) && isValidAccount(a) ? a : null
}

const clean = (s: string, max: number) =>
  s
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim()

/** Najwięcej bajtów w kodzie wg zasad НБУ (wersja 002, razem z adresem). */
const NBU_QR_MAX_BYTES = 507

const NBU_QR_PREFIX = 'https://qr.bank.gov.ua/'

/**
 * Treść kodu QR do przelewu wg zasad НБУ (постанова № 97 від 19.08.2025, додаток 3, wersja 002):
 * adres qr.bank.gov.ua + Base64URL z pól w osobnych wierszach (BCD, 002, UTF-8, UCT, BIC, odbiorca, IBAN,
 * kwota, kod odbiorcy, cel, referencja, opis, tekst na ekranie). Tylko hrywny i ukraiński IBAN.
 */
export function nbuQrPayload(inv: PaymentInvoice): string | null {
  if (!isHomeCurrency(inv.currency)) return null
  const iban = uaIban(inv.bank_account)
  const code = cleanUaTaxId(inv.seller?.nip)
  const name = clean(inv.seller?.name ?? '', 140)
  const due = amountDue(inv)
  if (!iban || !name || !hasCompanyCodeLength(code) || due <= 0) return null
  // „UAH3”, nie „UAH3.00”; gdy są kopiejki – zawsze dwie cyfry
  const amount = `UAH${Number.isInteger(due) ? due : due.toFixed(2)}`
  const payload = (purpose: string) => {
    const text = ['BCD', '002', '1', 'UCT', '', name, iban, amount, code, '', '', purpose, '']
      .map(l => l + '\n')
      .join('')
    const bin = Array.from(new TextEncoder().encode(text), b => String.fromCharCode(b)).join('')
    return NBU_QR_PREFIX + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  }
  const url = payload(clean(transferTitle(inv), 140))
  return url.length <= NBU_QR_MAX_BYTES ? url : null
}

/** Klucz zapamiętanego wyboru „Dodaj link do płatności” (osobno dla każdej firmy). */
export const paymentLinkPrefKey = (companyId: string) => `misk.invoice.payment_link.${companyId}`
