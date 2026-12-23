/**
 * Ukraińskie identyfikatory podatkowe:
 * - ЄДРПОУ – kod osoby prawnej (8 cyfr, cyfra kontrolna),
 * - РНОКПП – numer podatnika osoby fizycznej / ФОП (10 cyfr, cyfra kontrolna, zawiera datę urodzenia i płeć),
 * - ІПН – numer płatnika ПДВ (12 cyfr; sprawdzamy tylko format).
 */

const onlyDigits = (v: string) => v.replace(/[\s-]/g, '')

/** Cyfra kontrolna ЄДРПОУ dla pierwszych 7 cyfr. */
export function edrpouCheckDigit(first7: string): number {
  const d = first7.split('').map(Number)
  const code = Number(first7 + '0')
  // Dla kodów 30 000 000 – 60 000 000 wagi zaczynają się od 7
  const base = code < 30_000_000 || code > 60_000_000 ? [1, 2, 3, 4, 5, 6, 7] : [7, 1, 2, 3, 4, 5, 6]
  const sum = (w: number[]) => d.reduce((s, x, i) => s + x * w[i], 0) % 11
  let r = sum(base)
  if (r >= 10) {
    r = sum(base.map(w => w + 2))
    if (r >= 10) r = 0
  }
  return r
}

export function isValidEdrpou(value: string): boolean {
  const v = onlyDigits(value)
  if (!/^\d{8}$/.test(v)) return false
  return edrpouCheckDigit(v.slice(0, 7)) === Number(v[7])
}

const RNOKPP_WEIGHTS = [-1, 5, 7, 9, 4, 6, 10, 5, 7]

/** Cyfra kontrolna РНОКПП dla pierwszych 9 cyfr. */
export function rnokppCheckDigit(first9: string): number {
  const sum = first9.split('').reduce((s, x, i) => s + Number(x) * RNOKPP_WEIGHTS[i], 0)
  return (((sum % 11) + 11) % 11) % 10
}

export function isValidRnokpp(value: string): boolean {
  const v = onlyDigits(value)
  if (!/^\d{10}$/.test(v)) return false
  return rnokppCheckDigit(v.slice(0, 9)) === Number(v[9])
}

/** Data urodzenia z РНОКПП (pierwsze 5 cyfr = liczba dni od 31.12.1899). Zwraca 'YYYY-MM-DD'. */
export function rnokppBirthDate(value: string): string | null {
  const v = onlyDigits(value)
  if (!/^\d{10}$/.test(v)) return null
  const days = Number(v.slice(0, 5))
  const d = new Date(Date.UTC(1899, 11, 31) + days * 86_400_000)
  return d.toISOString().slice(0, 10)
}

/** Płeć z РНОКПП: 9. cyfra nieparzysta = mężczyzna, parzysta = kobieta. */
export function rnokppSex(value: string): 'M' | 'F' | null {
  const v = onlyDigits(value)
  if (!/^\d{10}$/.test(v)) return null
  return Number(v[8]) % 2 === 1 ? 'M' : 'F'
}

/** ІПН płatnika ПДВ: 12 cyfr (tylko format, bez cyfry kontrolnej). */
export function isValidVatIpn(value: string): boolean {
  return /^\d{12}$/.test(onlyDigits(value))
}

export type UaTaxIdKind = 'edrpou' | 'rnokpp' | 'ipn'

/** Rozpoznaje rodzaj identyfikatora po długości i sprawdza go. */
export function detectUaTaxId(value: string): { kind: UaTaxIdKind; valid: boolean } | null {
  const v = onlyDigits(value)
  if (/^\d{8}$/.test(v)) return { kind: 'edrpou', valid: isValidEdrpou(v) }
  if (/^\d{10}$/.test(v)) return { kind: 'rnokpp', valid: isValidRnokpp(v) }
  if (/^\d{12}$/.test(v)) return { kind: 'ipn', valid: true }
  return null
}

/** Kod kontrahenta bez spacji i kresek. */
export const cleanUaTaxId = (v: string | null | undefined): string => String(v ?? '').replace(/\D/g, '')

/** Długość kodu kontrahenta: ЄДРПОУ 8, РНОКПП 10, ІПН 12 cyfr (bez sprawdzania cyfry kontrolnej). */
export const hasTaxIdLength = (v: string | null | undefined): boolean => [8, 10, 12].includes(cleanUaTaxId(v).length)

/** Długość kodu firmy w MiSK: ЄДРПОУ (8) albo РНОКПП (10); ІПН to osobny numer płatnika ПДВ. */
export const hasCompanyCodeLength = (v: string | null | undefined): boolean => [8, 10].includes(cleanUaTaxId(v).length)

/** Kod kontrahenta na dokumencie: ЄДРПОУ, РНОКПП (cyfra kontrolna) albo ІПН. */
export const isValidUaTaxId = (v: string | null | undefined): boolean => detectUaTaxId(String(v ?? ''))?.valid === true

/** Kod firmy (sprzedawcy, konta): tylko ЄДРПОУ albo РНОКПП. */
export const isValidUaCompanyCode = (v: string | null | undefined): boolean => {
  const d = detectUaTaxId(String(v ?? ''))
  return !!d?.valid && d.kind !== 'ipn'
}

/**
 * Kody kontrahentów w tytule przelewu: 10 cyfr (też ze spacjami i kreskami) albo 8 cyfr ciągiem
 * z poprawną cyfrą kontrolną ЄДРПОУ – inaczej data „22122026” wyglądałaby jak kod firmy.
 */
export function taxIdsInText(text: string | null | undefined): string[] {
  const t = String(text ?? '')
  const ten = (t.match(/\d[\d -]{8,12}\d/g) ?? []).map(cleanUaTaxId).filter(n => n.length === 10)
  const eight = (t.match(/(?<!\d)\d{8}(?!\d)/g) ?? []).filter(isValidEdrpou)
  return [...new Set([...ten, ...eight])]
}

/** Pobieranie danych firmy z rejestru po kodzie: MiSK nie ma jeszcze dostępu do rejestru UA, przyciski są ukryte. */
export const COMPANY_REGISTRY_LOOKUP: boolean = false

export const TAX_ID_T = {
  format: 'Введіть код: ЄДРПОУ (8 цифр) або РНОКПП (10 цифр)',
  invalid: 'Код ЄДРПОУ або РНОКПП неправильний. Перевірте цифри.',
  buyerInvalid: 'Код покупця (ЄДРПОУ, РНОКПП або ІПН) неправильний. Перевірте цифри.',
  sellerInvalid: 'У картці компанії немає правильного коду ЄДРПОУ або РНОКПП',
  manualHint: 'ЄДРПОУ (8 цифр) або РНОКПП (10 цифр). Дані компанії впишіть нижче.',
} as const
