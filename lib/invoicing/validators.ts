/** Proste walidatory danych na fakturze. */

import { cleanAccount, onlyDigits } from '@/lib/country/pl/identifiers'

export { isValidNip, isValidAccount, cleanAccount } from '@/lib/country/pl/identifiers'

export function cleanNip(nip: string | null | undefined): string {
  return onlyDigits(nip)
}

/** Ładny zapis rachunku w grupach po 4 znaki (PL: 2 + 6×4). */
export function formatAccount(acc: string | null | undefined): string {
  const a = cleanAccount(acc)
  if (/^\d{26}$/.test(a))
    return (
      a.slice(0, 2) +
      ' ' +
      a
        .slice(2)
        .replace(/(.{4})/g, '$1 ')
        .trim()
    )
  return a.replace(/(.{4})/g, '$1 ').trim()
}

/** Rachunek do zapłaty podatku: z literami kraju („UA” + 27 cyfr), bez znaków spoza numeru; zapis w grupach po 4. */
export function accountForPayment(v: unknown): string | null {
  const a = String(v ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 34)
  return a ? formatAccount(a) : null
}
