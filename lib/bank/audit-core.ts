import { uaSupplierCode } from '@/lib/country/ua'
import { cleanNip } from '@/lib/invoicing/validators'
import { nameMatches } from './prepaid-core'

/** Strażnik wyciągów – część bez bazy (teksty i reguły kraju). Zapis: lib/bank/audit.ts. */

/** Wstępny filtr w bazie (ILIKE); dokładnie sprawdza looksLikeTopUp / TAX_PAYEE. */
export const TOPUP_LIKE = [
  '%поповнен%',
  '%передоплат%',
  '%аванс%',
  '%пополнен%',
  '%предоплат%',
  '%prepaid%',
  '%top%up%',
]
export const TAX_LIKE = ['%ДПС%', '%казначей%', '%податков%', '%ЄСВ%', '%пенсійн%фонд%']
/** Odbiorca to urząd skarbowy albo ZUS – takiej operacji nie łączymy z fakturą zakupową. */
export const TAX_PAYEE =
  /ДПС|ДЕРЖАВН\p{L}* ПОДАТКОВ|ПОДАТКОВ\p{L}* СЛУЖБ|КАЗНАЧЕЙ|(?<!\p{L})ЄСВ(?!\p{L})|ЄДИН\p{L}* ВНЕС|ПЕНСІЙН\p{L}* ФОНД/iu
export const T = {
  topupWrong: (tx: string, inv: string) =>
    `Zasilenie przedpłaty ${tx} było połączone z fakturą innego dostawcy ${inv} – odpięte automatycznie`,
  taxWrong: (tx: string, inv: string) =>
    `Przelew do urzędu ${tx} był połączony z fakturą zakupową ${inv} – odpięty automatycznie`,
  manual: (tx: string, inv: string) => `Do sprawdzenia: ręczne połączenie ${tx} z fakturą ${inv} wygląda na błędne`,
  mismatch: (tx: string, matched: string, payments: string) =>
    `Do sprawdzenia: operacja ${tx} ma rozliczone ${matched}, a zapisane wpłaty ${payments} – cofnij dopasowanie i dopasuj ponownie`,
  created: (n: number) => `Rozpoznano zasilenia przedpłat: ${n}`,
}
const NIP_LEN = 10
const normNip = (v: string | null | undefined) => uaSupplierCode(v)

/** Czy faktura należy do odbiorcy przelewu (nazwa albo NIP w tytule). */
export function sameSupplier(
  tx: { title: string | null; counterparty_name: string | null },
  inv: { seller_name: string | null; seller_nip: string | null },
) {
  if (nameMatches(inv.seller_name, tx.counterparty_name || tx.title)) return true
  const nip = normNip(inv.seller_nip)
  return !!nip && `${tx.title ?? ''} ${tx.counterparty_name ?? ''}`.replace(/\D/g, ' ').includes(nip)
}

const compactNo = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/**
 * Czy automatyczne połączenie operacji z fakturą jest błędne: zasilenie do innego dostawcy albo przelew do urzędu / ZUS,
 * a numeru faktury nie ma w tytule (np. zajęcie wierzytelności przez urząd z „NR FAKTURY: 26-FVS/0047” jest poprawne).
 */
export function wrongLink(
  tx: { title: string | null; counterparty_name: string | null },
  inv: { number: string | null; seller_name: string | null; seller_nip: string | null },
): 'tax' | 'topup' | null {
  const no = compactNo(inv.number)
  if (no.length >= 4 && compactNo(tx.title).includes(no)) return null
  if (TAX_PAYEE.test(`${tx.counterparty_name ?? ''} ${tx.title ?? ''}`)) return 'tax'
  return sameSupplier(tx, inv) ? null : 'topup'
}
