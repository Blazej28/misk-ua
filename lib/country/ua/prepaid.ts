/**
 * Konta przedpłatowe u dostawców – elementy ukraińskie (bez bazy):
 *  - kod dostawcy: ЄДРПОУ (8 cyfr), РНОКПП (10 cyfr) albo ІПН płatnika ПДВ (12 cyfr) zamiast polskiego NIP,
 *  - słowa w tytułach przelewów po ukraińsku (i rosyjsku, bo część banków i kontrahentów tak pisze),
 *  - porównywanie nazw z cyrylicą (bez form prawnych typu ТОВ, ФОП, ПП).
 */

const digits = (v: string | null | undefined) => String(v ?? '').replace(/\D/g, '')

/** Kod podatkowy dostawcy w wersji UA: same cyfry, gdy to ЄДРПОУ (8), РНОКПП (10) albo ІПН ПДВ (12); inaczej ''. */
export function uaSupplierCode(v: string | null | undefined): string {
  const d = digits(v)
  return d.length === 8 || d.length === 10 || d.length === 12 ? d : ''
}

/** Kody ЄДРПОУ / РНОКПП / ІПН zapisane w tytule przelewu albo nazwie odbiorcy (osobne ciągi 8, 10 lub 12 cyfr). */
export function uaCodesInText(text: string | null | undefined): Set<string> {
  const out = new Set<string>()
  for (const m of String(text ?? '').matchAll(/(?<![\d\p{L}])\d{8}(?:\d{2}(?:\d{2})?)?(?![\d\p{L}])/gu)) out.add(m[0])
  return out
}

/**
 * Tytuł przelewu, który wygląda na zasilenie konta u dostawcy (a nie zapłatę faktury):
 * „поповнення рахунку / балансу / картки”, „передоплата”, „аванс”, „депозит”, a także rosyjskie
 * „пополнение”, „предоплата” i angielskie „top-up”, „prepaid”.
 */
export const UA_TOPUP_TITLE =
  /поповненн[яі]\s+(особового\s+)?(рахунк|балансу|картк|паливн|депозит|гаманц|абонент)|передоплат|попередн\p{L}*\s+оплат|(?<!\p{L})аванс(у|ом|ов\p{L}*\s+(платіж|оплат)\p{L}*)?(?!\p{L})|депозит\s+(клієнт|паливн)|пополнени[ея]\s+(лицевого\s+)?(сч[её]т|баланс|карт)|предоплат|pre-?paid|top[ -]?up/iu

/** Przelewy, które nie są zasileniem u dostawcy: własne rachunki, zaliczki dla pracowników (płace, delegacje). */
export const UA_NOT_TOPUP =
  /власн\p{L}*\s+рахун|між\s+власн|переказ\s+власн|зарплат|заробітн|відрядж|підзвіт|своих\s+сч/iu

/** Formy prawne i słowa, które nie odróżniają firm (ТОВ, ФОП, ПП, ТзОВ…). */
const UA_STOP = new Set([
  'тов',
  'тзов',
  'товариство',
  'обмеженою',
  'відповідальністю',
  'фоп',
  'фізична',
  'особа',
  'підприємець',
  'пп',
  'приватне',
  'підприємство',
  'ат',
  'пат',
  'прат',
  'акціонерне',
  'кп',
  'дп',
  'державне',
  'комунальне',
  'спільне',
  'компанія',
  'ооо',
  'чп',
  'фирма',
  'фірма',
  'україна',
  'украина',
  'ltd',
  'llc',
  'llp',
  'inc',
  'gmbh',
  'ukraine',
  'company',
])

/** Znaczące słowa nazwy (litery dowolnego alfabetu, małe, bez form prawnych). */
export function uaWords(s: string | null | undefined): Set<string> {
  return new Set(
    String(s ?? '')
      .toLowerCase()
      .replace(/[«»"'’ʼ`]/g, '')
      .split(/[^\p{L}\p{N}]+/u)
      .filter(w => w.length > 2 && !UA_STOP.has(w)),
  )
}

/** Tekst do szukania „słów w tytule”: wielkie litery i cyfry dowolnego alfabetu, bez spacji i znaków. */
export function uaCompact(s: string | null | undefined): string {
  return String(s ?? '')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}

/**
 * Ten sam dostawca po kodzie: równe kody albo ІПН płatnika ПДВ (12 cyfr) zbudowany z kodu firmy –
 * dla osoby prawnej pierwsze 7 cyfr ІПН to ЄДРПОУ bez cyfry kontrolnej, dla ФОП pierwsze 10 cyfr to РНОКПП.
 * Faktura (податкова накладна) często ma ІПН, a wyciąg i рахунок – ЄДРПОУ.
 */
export function sameUaSupplier(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = uaSupplierCode(a)
  const y = uaSupplierCode(b)
  if (!x || !y) return false
  if (x === y) return true
  const [short, long] = x.length < y.length ? [x, y] : [y, x]
  if (long.length !== 12) return false
  if (short.length === 8) return long.startsWith(short.slice(0, 7))
  if (short.length === 10) return long.startsWith(short)
  return false
}
