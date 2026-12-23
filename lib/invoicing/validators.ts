/** Proste walidatory danych na fakturze. */

export function cleanNip(nip: string | null | undefined): string {
  return String(nip ?? '').replace(/[^0-9]/g, '')
}

export function isValidNip(nip: string | null | undefined): boolean {
  const n = cleanNip(nip)
  if (!/^\d{10}$/.test(n)) return false
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7]
  const sum = w.reduce((s, x, i) => s + x * Number(n[i]), 0)
  return sum % 11 === Number(n[9])
}

export function cleanAccount(acc: string | null | undefined): string {
  return String(acc ?? '').replace(/\s/g, '').toUpperCase()
}

/** IBAN (z kodem kraju) albo polski NRB (26 cyfr). */
export function isValidAccount(acc: string | null | undefined): boolean {
  let a = cleanAccount(acc)
  if (/^\d{26}$/.test(a)) a = 'PL' + a
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(a)) return false
  const rearranged = a.slice(4) + a.slice(0, 4)
  const digits = rearranged.replace(/[A-Z]/g, ch => String(ch.charCodeAt(0) - 55))
  let rem = 0
  for (const ch of digits) rem = (rem * 10 + Number(ch)) % 97
  return rem === 1
}

/** Ładny zapis rachunku w grupach po 4 znaki (PL: 2 + 6×4). */
export function formatAccount(acc: string | null | undefined): string {
  const a = cleanAccount(acc)
  if (/^\d{26}$/.test(a)) return a.slice(0, 2) + ' ' + a.slice(2).replace(/(.{4})/g, '$1 ').trim()
  return a.replace(/(.{4})/g, '$1 ').trim()
}

/** Rachunek do zapłaty podatku: z literami kraju („UA” + 27 cyfr), bez znaków spoza numeru; zapis w grupach po 4. */
export function accountForPayment(v: unknown): string | null {
  const a = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 34)
  return a ? formatAccount(a) : null
}
