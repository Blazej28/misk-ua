/**
 * Plik KEDU 5.6 (XML) z deklaracją ZUS DRA osoby opłacającej składki wyłącznie za siebie (JDG, wspólnik spółki osobowej
 * bez pracowników) – do importu w ePłatniku (eZUS: Dokumenty → „Import KEDU”) albo w Płatniku. Dokument trafia tam jako
 * roboczy; wysyła go i podpisuje księgowa lub klient.
 *
 * Schemat: kedu_5_6.xsd z BIP ZUS (namespace http://www.zus.pl/2024/KEDU_5_6), kopia w tests/fixtures/kedu/.
 * Pola i bloki wg wzoru DRA 0557/25 (rok 2026) i poradnika ZUS DRA (przykład: skala, maj 2026).
 * Czyste funkcje, bez bazy (testy: tests/zus-kedu.test.ts).
 */

export const KEDU_NS = 'http://www.zus.pl/2024/KEDU_5_6'

/** Kod tytułu ubezpieczenia osoby prowadzącej działalność (4 cyfry) – wybór w oknie „Plik KEDU”. */
export const TITLE_CODES = [
  { code: '0510', label: '05 10 – pełny ZUS' },
  { code: '0570', label: '05 70 – preferencyjny (pierwsze 24 miesiące)' },
  { code: '0590', label: '05 90 – Mały ZUS Plus' },
  { code: '0540', label: '05 40 – ulga na start (tylko zdrowotna)' },
] as const
export type TitleCode = (typeof TITLE_CODES)[number]['code']
export const isTitleCode = (v: unknown): v is TitleCode => TITLE_CODES.some(t => t.code === v)

export function defaultTitleCode(variant: string | null | undefined, baseOverride: number | null | undefined): TitleCode {
  if (variant === 'ulga_na_start') return '0540'
  if (variant === 'preferencyjny') return baseOverride && baseOverride > 0 ? '0590' : '0570'
  return '0510'
}

export type HealthForm = 'skala' | 'liniowy' | 'ryczalt'

export interface DraSelfInput {
  /** okres YYYY-MM */
  month: string
  /** 15 albo 20 – kod terminu w bloku I (3 = do 15., 6 = do 20. dnia) */
  dueDay: 15 | 20
  /** numer deklaracji za okres: 1 = pierwsza, kolejne przy korektach */
  number?: number
  payer: {
    nip: string
    regon?: string | null
    pesel?: string | null
    shortName: string
    lastName?: string | null
    firstName?: string | null
    birthDate?: string | null
  }
  titleCode: TitleCode
  /** 2. i 3. cyfra kodu: prawo do emerytury/renty, stopień niepełnosprawności (zwykle 0 i 0) */
  pensionDigit?: string
  disabilityDigit?: string
  /** podstawa składek społecznych (0 przy uldze na start) */
  socialBase: number
  accidentRatePct: number
  emerytalna: number
  rentowa: number
  chorobowa: number
  wypadkowa: number
  fp: number
  health: {
    form: HealthForm
    /** skala/liniowy: dochód z poprzedniego miesiąca; ryczałt: przychód od początku roku */
    income: number
    base: number
    amount: number
  }
  /** data wypełnienia (blok XIII), YYYY-MM-DD */
  filledOn: string
  program?: { producent: string; symbol: string; wersja: string }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const amt = (n: number) => (Math.round(Math.max(0, n) * 100) / 100).toFixed(2)
const r2 = (n: number) => Math.round(n * 100) / 100
const digits = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '')

/** Element z treścią; pusty albo null = pominięty (schemat nie pozwala na puste pola). */
function el(name: string, value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  return `<${name}>${esc(String(value))}</${name}>`
}
function block(name: string, inner: string): string {
  return inner ? `<${name}>${inner}</${name}>` : ''
}
/** Kwota > 0 albo nic (zerowych pól wzór nie wypełnia). */
const money = (name: string, n: number) => (r2(n) > 0 ? el(name, amt(n)) : '')

export interface DraTotals {
  social: number
  health: number
  fp: number
  toPay: number
}

export function draTotals(i: DraSelfInput): DraTotals {
  const social = r2(i.emerytalna + i.rentowa + i.chorobowa + i.wypadkowa)
  const health = r2(i.health.amount)
  const fp = r2(i.fp)
  return { social, health, fp, toPay: r2(social + health + fp) }
}

/** Sprawdzenie danych przed zbudowaniem pliku – lista błędów po polsku (pusta = można generować). */
export function validateDraInput(i: DraSelfInput): string[] {
  const err: string[] = []
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(i.month)) err.push('Nieprawidłowy okres')
  if (!/^\d{10}$/.test(digits(i.payer.nip))) err.push('Firma nie ma poprawnego NIP (10 cyfr)')
  const regon = digits(i.payer.regon)
  if (regon && !/^(\d{9}|\d{14})$/.test(regon)) err.push('REGON musi mieć 9 albo 14 cyfr')
  const pesel = digits(i.payer.pesel)
  if (pesel && !/^\d{11}$/.test(pesel)) err.push('PESEL musi mieć 11 cyfr')
  if (!i.payer.shortName.trim()) err.push('Brak nazwy firmy')
  if (i.titleCode !== '0540' && !(i.socialBase > 0)) err.push('Brak podstawy składek społecznych')
  if (!(i.health.amount > 0)) err.push('Brak składki zdrowotnej')
  if (!(i.accidentRatePct > 0 && i.accidentRatePct < 100)) err.push('Nieprawidłowa stopa składki wypadkowej')
  return err
}

/** Deklaracja ZUS DRA (element ZUSDRA) osoby opłacającej składki wyłącznie za siebie. */
export function buildDraSelf(i: DraSelfInput, idDokumentu = 1): string {
  const [y, m] = i.month.split('-')
  const t = draTotals(i)
  const socialOn = i.titleCode !== '0540'
  const nip = digits(i.payer.nip)
  const regon = digits(i.payer.regon)
  const pesel = digits(i.payer.pesel)

  const I =
    el('p1', i.dueDay === 15 ? '3' : '6') +
    block('p2', el('p1', String(Math.min(99, Math.max(1, i.number ?? 1))).padStart(2, '0')) + el('p2', `${y}-${m}`))

  const II =
    el('p1', nip) +
    el('p2', regon || null) +
    el('p3', pesel || null) +
    el('p6', i.payer.shortName.trim().slice(0, 31)) +
    el('p7', (i.payer.lastName ?? '').trim().slice(0, 31) || null) +
    el('p8', (i.payer.firstName ?? '').trim().slice(0, 22) || null) +
    el('p9', i.payer.birthDate || null)

  const III = el('p1', '1') + (socialOn ? el('p3', (Math.round(i.accidentRatePct * 100) / 100).toFixed(2)) : '')

  // Blok IV: składki finansuje ubezpieczony (wiersz „ubezpieczonych”: 04, 05, 06 oraz 22, 23, 24)
  const er = r2(i.emerytalna + i.rentowa)
  const cw = r2(i.chorobowa + i.wypadkowa)
  const IV = socialOn
    ? money('p1', i.emerytalna) +
      money('p2', i.rentowa) +
      money('p3', er) +
      money('p4', i.emerytalna) +
      money('p5', i.rentowa) +
      money('p6', er) +
      money('p19', i.chorobowa) +
      money('p20', i.wypadkowa) +
      money('p21', cw) +
      money('p22', i.chorobowa) +
      money('p23', i.wypadkowa) +
      money('p24', cw) +
      money('p37', t.social)
    : ''

  // Blok VI: zdrowotna finansowana przez ubezpieczonego (p. 02), do przekazania (05) i do zapłaty (07)
  const VI = money('p2', t.health) + money('p5', t.health) + money('p7', t.health)

  // Blok VII: FP i FS (tylko gdy podstawa co najmniej minimalne wynagrodzenie)
  const VII = money('p1', t.fp) + money('p3', t.fp)

  const IX = money('p2', t.toPay)

  const X = socialOn
    ? block('p1', el('p1', i.titleCode) + el('p2', i.pensionDigit ?? '0') + el('p3', i.disabilityDigit ?? '0')) +
      money('p2', i.socialBase) +
      money('p3', i.chorobowa > 0 ? i.socialBase : 0) +
      money('p4', i.socialBase) +
      money('p5', i.health.base)
    : block('p1', el('p1', i.titleCode) + el('p2', i.pensionDigit ?? '0') + el('p3', i.disabilityDigit ?? '0')) + money('p5', i.health.base)

  const h = i.health
  const XI =
    h.form === 'skala'
      ? el('p1', '1') + el('p2', amt(h.income)) + money('p3', h.base) + money('p4', h.amount)
      : h.form === 'liniowy'
        ? el('p5', '1') + el('p6', amt(h.income)) + money('p7', h.base) + money('p8', h.amount)
        : el('p12', '1') + el('p13', amt(h.income)) + money('p16', h.base) + money('p17', h.amount)

  const XIII = el('p1', i.filledOn)

  return (
    `<ZUSDRA id_dokumentu="${idDokumentu}">` +
    block('I', I) +
    block('II', II) +
    block('III', III) +
    block('IV', IV) +
    block('VI', VI) +
    block('VII', VII) +
    block('IX', IX) +
    block('X', X) +
    block('XI', XI) +
    block('XIII', XIII) +
    '</ZUSDRA>'
  )
}

/** Cały plik KEDU z jednym lub kilkoma dokumentami. */
export function buildKedu(documents: string[], program = { producent: 'MiSK', symbol: 'MiSK - Moja Interaktywna Super Ksiegowa', wersja: '1' }): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<KEDU xmlns="${KEDU_NS}" wersja_schematu="1">` +
    '<naglowek.KEDU><program>' +
    el('producent', program.producent) +
    el('symbol', program.symbol) +
    el('wersja', program.wersja) +
    '</program></naglowek.KEDU>' +
    documents.join('') +
    '</KEDU>\n'
  )
}

/** Podstawa i składka zdrowotna właściciela wg formy opodatkowania (parametry roku). */
export function ownerHealthDetails(
  form: HealthForm,
  prevIncomeAfterSocial: number,
  yearRevenueToDate: number,
  p: { minWage: number; healthMin: number; healthScaleRate: number; healthLinearRate: number; healthRyczalt: { upTo60k: number; upTo300k: number; above300k: number } },
): { income: number; base: number; amount: number } {
  if (form === 'ryczalt') {
    const amount = yearRevenueToDate > 300_000 ? p.healthRyczalt.above300k : yearRevenueToDate > 60_000 ? p.healthRyczalt.upTo300k : p.healthRyczalt.upTo60k
    return { income: r2(yearRevenueToDate), base: r2(amount / 0.09), amount }
  }
  const income = r2(Math.max(0, prevIncomeAfterSocial))
  const rate = form === 'liniowy' ? p.healthLinearRate : p.healthScaleRate
  const computed = r2(income * rate)
  // minimum: podstawa 75% minimalnego wynagrodzenia (od 2025 r.), składka = p.healthMin
  if (computed < p.healthMin) return { income, base: r2(p.minWage * 0.75), amount: p.healthMin }
  return { income, base: income, amount: computed }
}

export function keduFileName(month: string, nip: string): string {
  return `DRA_${month}_${digits(nip)}.xml`
}
