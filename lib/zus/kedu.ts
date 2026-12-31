/**
 * Plik KEDU 5.7 (XML) z deklaracją ZUS DRA osoby opłacającej składki wyłącznie za siebie (JDG, wspólnik spółki osobowej
 * bez pracowników) – do importu w ePłatniku (eZUS: Dokumenty → „Import KEDU”) albo w Płatniku. Dokument trafia tam jako
 * roboczy; wysyła go i podpisuje księgowa lub klient.
 *
 * Schemat: kedu_5_7.xsd z BIP ZUS (namespace http://www.zus.pl/2026/KEDU_5_7), kopia w tests/fixtures/kedu/.
 * Pola i bloki wg wzoru DRA (rok 2026) i poradnika ZUS DRA (przykład: skala, maj 2026).
 * Czyste funkcje, bez bazy (testy: tests/zus-kedu.test.ts).
 */

import { round2 } from '@/lib/utils'
import { xmlEscape } from '@/lib/xml-text'

export const KEDU_NS = 'http://www.zus.pl/2026/KEDU_5_7'

/** Kod tytułu ubezpieczenia osoby prowadzącej działalność (4 cyfry) – wybór w oknie „Plik KEDU”. */
export const TITLE_CODES = [
  { code: '0510', label: '05 10 – pełny ZUS' },
  { code: '0570', label: '05 70 – preferencyjny (pierwsze 24 miesiące)' },
  { code: '0590', label: '05 90 – Mały ZUS Plus' },
  { code: '0540', label: '05 40 – ulga na start (tylko zdrowotna)' },
] as const
export type TitleCode = (typeof TITLE_CODES)[number]['code']
export const isTitleCode = (v: unknown): v is TitleCode => TITLE_CODES.some(t => t.code === v)

export function defaultTitleCode(
  variant: string | null | undefined,
  baseOverride: number | null | undefined,
): TitleCode {
  if (variant === 'ulga_na_start') return '0540'
  if (variant === 'preferencyjny') return baseOverride && baseOverride > 0 ? '0590' : '0570'
  return '0510'
}

/** Kod tytułu na miesiąc zwolnienia ze składek („wakacje składkowe”) – wyjaśnienia ZUS do wniosku RWS. */
const HOLIDAY_CODES: Record<TitleCode, string | null> = {
  '0510': '05 14',
  '0570': '05 74',
  '0590': '05 94',
  '0540': null, // ulga na start: nie ma składek społecznych, z których można zwolnić
}

/**
 * Czego plik nie zawiera, a co właściciel może musieć wykazać w ePłatniku: zwolnienie ze składek za wybrany miesiąc
 * i roczne rozliczenie składki zdrowotnej (dokumenty za kwiecień: DRA blok XII albo RCA blok III.F).
 */
export function ownerKeduNotes(month: string, titleCode: TitleCode, withRca: boolean): string[] {
  const notes: string[] = []
  const code = `${titleCode.slice(0, 2)} ${titleCode.slice(2)}`
  const holiday = HOLIDAY_CODES[titleCode]
  if (holiday)
    notes.push(
      `Wakacje składkowe: plik liczy pełne składki. Jeśli ZUS zwolnił właściciela ze składek za ten miesiąc, dodaj w ePłatniku raport RCA z kodem ${holiday} (składki społeczne z budżetu państwa), w raporcie RCA z kodem ${code} zostaw zdrowotną (i dobrowolną chorobową, jeśli nie obejmuje jej zwolnienie) i przelicz DRA.`,
    )
  if (month.endsWith('-04'))
    notes.push(
      `Roczne rozliczenie składki zdrowotnej właściciela składa się w dokumentach za kwiecień. Plik go nie zawiera – uzupełnij w ePłatniku ${withRca ? 'blok III.F w raporcie RCA właściciela' : 'blok XII w DRA'}.`,
    )
  return notes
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

const esc = (s: string) => xmlEscape(s)
const amt = (n: number) => (Math.round(Math.max(0, n) * 100) / 100).toFixed(2)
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
const money = (name: string, n: number) => (round2(n) > 0 ? el(name, amt(n)) : '')

export interface DraTotals {
  social: number
  health: number
  fp: number
  toPay: number
}

export function draTotals(i: DraSelfInput): DraTotals {
  const social = round2(i.emerytalna + i.rentowa + i.chorobowa + i.wypadkowa)
  const health = round2(i.health.amount)
  const fp = round2(i.fp)
  return { social, health, fp, toPay: round2(social + health + fp) }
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

export type Payer = DraSelfInput['payer']

/** Blok II DRA i RCA: dane identyfikacyjne płatnika (osoba fizyczna z PESEL, imieniem i nazwiskiem; spółka tylko NIP, REGON, nazwa). */
export function payerBlock(p: Payer): string {
  return (
    el('p1', digits(p.nip)) +
    el('p2', digits(p.regon) || null) +
    el('p3', digits(p.pesel) || null) +
    el('p6', p.shortName.trim().slice(0, 31)) +
    el('p7', (p.lastName ?? '').trim().slice(0, 31) || null) +
    el('p8', (p.firstName ?? '').trim().slice(0, 22) || null) +
    el('p9', p.birthDate || null)
  )
}

/** Deklaracja ZUS DRA (element ZUSDRA) osoby opłacającej składki wyłącznie za siebie. */
export function buildDraSelf(i: DraSelfInput, idDokumentu = 1): string {
  const [y, m] = i.month.split('-')
  const t = draTotals(i)
  const socialOn = i.titleCode !== '0540'
  const I =
    el('p1', i.dueDay === 15 ? '3' : '6') +
    block('p2', el('p1', String(Math.min(99, Math.max(1, i.number ?? 1))).padStart(2, '0')) + el('p2', `${y}-${m}`))

  const II = payerBlock(i.payer)

  const III = el('p1', '1') + (socialOn ? el('p3', (Math.round(i.accidentRatePct * 100) / 100).toFixed(2)) : '')

  // Blok IV: składki finansuje ubezpieczony (wiersz „ubezpieczonych”: 04, 05, 06 oraz 22, 23, 24)
  const er = round2(i.emerytalna + i.rentowa)
  const cw = round2(i.chorobowa + i.wypadkowa)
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
    : block('p1', el('p1', i.titleCode) + el('p2', i.pensionDigit ?? '0') + el('p3', i.disabilityDigit ?? '0')) +
      money('p5', i.health.base)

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
export function buildKedu(
  documents: string[],
  program = { producent: 'MiSK', symbol: 'MiSK - Moja Interaktywna Super Ksiegowa', wersja: '1' },
): string {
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
  p: {
    minWage: number
    healthMin: number
    /** minimalna podstawa zdrowotnej (od 2.2026: 100% minimalnego wynagrodzenia) */
    healthMinBase?: number
    healthScaleRate: number
    healthLinearRate: number
    /** null = brak komunikatu GUS – przekaż kwoty symulacji z healthRyczaltAmounts() i zablokuj plik */
    healthRyczalt: { upTo60k: number; upTo300k: number; above300k: number } | null
  },
): { income: number; base: number; amount: number } {
  if (form === 'ryczalt') {
    if (!p.healthRyczalt) throw new Error('Brak kwot składki zdrowotnej na ryczałcie (komunikat Prezesa GUS)')
    const amount =
      yearRevenueToDate > 300_000
        ? p.healthRyczalt.above300k
        : yearRevenueToDate > 60_000
          ? p.healthRyczalt.upTo300k
          : p.healthRyczalt.upTo60k
    return { income: round2(yearRevenueToDate), base: round2(amount / 0.09), amount }
  }
  const income = round2(Math.max(0, prevIncomeAfterSocial))
  const rate = form === 'liniowy' ? p.healthLinearRate : p.healthScaleRate
  const computed = round2(income * rate)
  // minimum: podstawa i kwota z parametrów miesiąca (rok składkowy luty–styczeń; 75% tylko w roku składkowym 2.2025–1.2026)
  if (computed < p.healthMin) return { income, base: round2(p.healthMinBase ?? p.minWage), amount: p.healthMin }
  return { income, base: income, amount: computed }
}

export function keduFileName(month: string, nip: string): string {
  return `DRA_${month}_${digits(nip)}.xml`
}

// ───────────────────────── Pracodawca: DRA + RCA ─────────────────────────
//
// Płatnik, który rozlicza kogoś poza sobą (pracownicy, zleceniobiorcy), składa DRA z sumami i raport ZUS RCA
// z blokiem III dla każdej osoby. Właściciel JDG rozlicza wtedy także siebie w RCA (blok III z częścią E – forma
// opodatkowania), a bloków X i XI DRA nie wypełnia (są dla osób płacących wyłącznie za siebie).
// Numery pól wg poradników ZUS RCA i ZUS DRA (maj 2026) i opisu EWD „Zakres informacyjny dokumentów”.

/** Kody tytułu: pracownik, zleceniobiorca. */
export const EMPLOYEE_TITLE = '0110'
export const CIVIL_TITLE = '0411'

export const RATES = {
  pension: 0.0976, // emerytalna: ubezpieczony i płatnik po 9,76%
  disabilityInsured: 0.015,
  disabilityPayer: 0.065,
  sickness: 0.0245,
  fp: 0.0245,
  fgsp: 0.001,
  health: 0.09,
}

export interface RcaPerson {
  lastName: string
  firstName: string
  /** PESEL (typ identyfikatora P) albo numer dokumentu, gdy idType 1 (dowód) lub 2 (paszport) */
  pesel: string
  idType?: 'P' | '1' | '2'
  /** 4 cyfry kodu tytułu ubezpieczenia */
  titleCode: string
  pensionDigit?: string
  disabilityDigit?: string
  /** wymiar czasu pracy (tylko pracownicy), np. 1/1 */
  workTime?: { num: number; den: number }
  /** roczny limit podstawy emerytalnej i rentowej przekroczony wg listy płac płatnika (RCA III.B 02) */
  overAnnualCap?: boolean
  /** podstawy: emerytalne i rentowe, chorobowe (0 = bez chorobowego), wypadkowe */
  pensionBase: number
  sicknessBase: number
  accidentBase: number
  /** składki finansowane przez ubezpieczonego (RCA III.B 07–10) */
  ub: { emerytalna: number; rentowa: number; chorobowa: number; wypadkowa: number }
  /** składki finansowane przez płatnika (RCA III.B 11, 12, 14) */
  pl: { emerytalna: number; rentowa: number; wypadkowa: number }
  /** zdrowotna (RCA III.C 01 i 04) – finansuje ubezpieczony */
  healthBase: number
  health: number
  /** forma opodatkowania właściciela (RCA III.E) – tylko właściciel JDG */
  zdr?: { form: HealthForm; income: number; base: number; amount: number }
  /** FP i FS oraz FGŚP od tej osoby (tylko do sum w DRA blok VII) */
  fp: number
  fgsp: number
  /** wpłata PPK finansowana przez płatnika (RCA III.B 28, tylko informacyjnie – nie wchodzi do składek) */
  ppkPayer?: number
  /** ulga w FP i FGŚP z Kadr (tylko do podglądu) */
  fpRelief?: boolean
  /** wynagrodzenie chorobowe w podstawie zdrowotnej (tylko do podglądu) */
  sickPay?: number
  /** do podglądu: „umowa o pracę”, „umowa zlecenie”, „właściciel” */
  source?: string
}

export interface DraEmployerInput {
  month: string
  dueDay: 15 | 20
  number?: number
  payer: Payer
  accidentRatePct: number
  persons: RcaPerson[]
  filledOn: string
  /** zasiłki wypłacone przez płatnika w miesiącu (DRA blok V): chorobowe 313, wypadkowe 314 */
  benefits?: { sickness: number; accident: number }
  /** świadczenia i przerwy do raportu RSA */
  rsa?: RsaEntry[]
}

/** Czy osoba (wg PESEL) skończyła 55 lat (kobieta) albo 60 lat (mężczyzna) przed miesiącem rozliczenia – wtedy bez FP i FGŚP. */
export function fpExemptByAge(pesel: string, month: string): boolean {
  const p = digits(pesel)
  if (p.length !== 11) return false
  const yy = Number(p.slice(0, 2))
  let mm = Number(p.slice(2, 4))
  const dd = Number(p.slice(4, 6))
  let century = 1900
  if (mm > 80) ((century = 1800), (mm -= 80))
  else if (mm > 60) ((century = 2200), (mm -= 60))
  else if (mm > 40) ((century = 2100), (mm -= 40))
  else if (mm > 20) ((century = 2000), (mm -= 20))
  const male = Number(p[9]) % 2 === 1
  const age = male ? 60 : 55
  // zwolnienie od miesiąca następującego po miesiącu, w którym osoba osiągnęła wiek
  const reached = `${century + yy + age}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
  return reached.slice(0, 7) < month
}

/**
 * Składki pracownika (umowa o pracę: chorobowa obowiązkowa) albo zleceniobiorcy (chorobowa dobrowolna)
 * od przychodu w miesiącu. FP i FS tylko gdy podstawa (w przeliczeniu na pełny miesiąc) co najmniej minimalne; FGŚP zawsze,
 * oba bez osób 55+/60+ (fpExempt).
 */
export function workerContributions(opts: {
  kind: 'employee' | 'civil'
  base: number
  sickness: boolean
  /** podstawa emerytalna i rentowa po rocznym limicie (30-krotność); brak = `base` */
  pensionBase?: number
  accidentRatePct: number
  minWage: number
  /** najwyższa podstawa dobrowolnego chorobowego (art. 20 ust. 3 ustawy systemowej) – tylko zlecenie */
  sicknessCap?: number
  /** podstawa w przeliczeniu na pełny miesiąc (próg FP); brak = `base` */
  monthlyBase?: number
  fpExempt?: boolean
  /** tylko zdrowotna (np. zlecenie przy innym tytule do ubezpieczeń) */
  healthOnly?: boolean
}): Pick<
  RcaPerson,
  'pensionBase' | 'sicknessBase' | 'accidentBase' | 'ub' | 'pl' | 'healthBase' | 'health' | 'fp' | 'fgsp'
> {
  const base = round2(Math.max(0, opts.base))
  if (opts.healthOnly) {
    return {
      pensionBase: 0,
      sicknessBase: 0,
      accidentBase: 0,
      ub: { emerytalna: 0, rentowa: 0, chorobowa: 0, wypadkowa: 0 },
      pl: { emerytalna: 0, rentowa: 0, wypadkowa: 0 },
      healthBase: base,
      health: round2(base * RATES.health),
      fp: 0,
      fgsp: 0,
    }
  }
  const pensionBase = round2(Math.min(base, Math.max(0, opts.pensionBase ?? base)))
  const sick = opts.kind === 'employee' || opts.sickness
  const sicknessBase = !sick ? 0 : opts.kind === 'civil' ? Math.min(base, opts.sicknessCap ?? base) : base
  const ub = {
    emerytalna: round2(pensionBase * RATES.pension),
    rentowa: round2(pensionBase * RATES.disabilityInsured),
    chorobowa: round2(sicknessBase * RATES.sickness),
    wypadkowa: 0,
  }
  const pl = {
    emerytalna: round2(pensionBase * RATES.pension),
    rentowa: round2(pensionBase * RATES.disabilityPayer),
    wypadkowa: round2((base * opts.accidentRatePct) / 100),
  }
  const healthBase = round2(base - ub.emerytalna - ub.rentowa - ub.chorobowa)
  return {
    pensionBase,
    sicknessBase,
    accidentBase: base,
    ub,
    pl,
    healthBase,
    health: round2(healthBase * RATES.health),
    fp: !opts.fpExempt && Math.max(base, opts.monthlyBase ?? 0) >= opts.minWage ? round2(base * RATES.fp) : 0,
    fgsp: opts.fpExempt ? 0 : round2(base * RATES.fgsp),
  }
}

/** Łączy wpisy tej samej osoby z tym samym kodem tytułu (np. dwie listy płac w miesiącu) – przelicza od sumy podstaw. */
export function personKey(p: Pick<RcaPerson, 'pesel' | 'titleCode' | 'idType'>) {
  return p.idType && p.idType !== 'P' ? `${p.idType}${p.pesel}|${p.titleCode}` : `${digits(p.pesel)}|${p.titleCode}`
}

/** Identyfikator w bloku A raportów: PESEL albo seria i numer dokumentu. */
export const idValid = (p: { pesel: string; idType?: 'P' | '1' | '2' }) =>
  p.idType && p.idType !== 'P' ? /^[A-Z0-9]{3,11}$/.test(p.pesel) : /^\d{11}$/.test(digits(p.pesel))
const idBlock = (p: { pesel: string; idType?: 'P' | '1' | '2' }) =>
  p.idType && p.idType !== 'P'
    ? el('p3', p.idType) + el('p4', p.pesel.slice(0, 11))
    : el('p3', 'P') + el('p4', digits(p.pesel))

const ubSum = (p: RcaPerson) => round2(p.ub.emerytalna + p.ub.rentowa + p.ub.chorobowa + p.ub.wypadkowa)
const plSum = (p: RcaPerson) => round2(p.pl.emerytalna + p.pl.rentowa + p.pl.wypadkowa)

export interface EmployerTotals {
  persons: number
  social: number
  socialInsured: number
  socialPayer: number
  health: number
  fp: number
  fgsp: number
  /** zasiłki do potrącenia (DRA V 05) */
  deduct: number
  toPay: number
}

export function employerTotals(i: DraEmployerInput): EmployerTotals {
  const s = (f: (p: RcaPerson) => number) => round2(i.persons.reduce((a, p) => a + f(p), 0))
  const socialInsured = s(ubSum)
  const socialPayer = s(plSum)
  const health = s(p => p.health)
  const fp = s(p => p.fp)
  const fgsp = s(p => p.fgsp)
  const social = round2(socialInsured + socialPayer)
  const deduct = round2((i.benefits?.sickness ?? 0) + (i.benefits?.accident ?? 0))
  return {
    persons: i.persons.length,
    social,
    socialInsured,
    socialPayer,
    health,
    fp,
    fgsp,
    deduct,
    toPay: round2(Math.max(0, social + health + fp + fgsp - deduct)),
  }
}

export function validateEmployerInput(i: DraEmployerInput): string[] {
  const err: string[] = []
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(i.month)) err.push('Nieprawidłowy okres')
  if (!/^\d{10}$/.test(digits(i.payer.nip))) err.push('Firma nie ma poprawnego NIP (10 cyfr)')
  const regon = digits(i.payer.regon)
  if (regon && !/^(\d{9}|\d{14})$/.test(regon)) err.push('REGON musi mieć 9 albo 14 cyfr')
  if (!i.payer.shortName.trim()) err.push('Brak nazwy firmy')
  if (!(i.accidentRatePct > 0 && i.accidentRatePct < 100)) err.push('Nieprawidłowa stopa składki wypadkowej')
  if (!i.persons.length)
    err.push('W tym miesiącu nie ma nikogo do rozliczenia (brak wypłat z list płac i rachunków do umów zlecenia).')
  const noId = i.persons.filter(p => !idValid(p))
  if (noId.length)
    err.push(
      `Brak PESEL: ${noId.map(p => `${p.firstName} ${p.lastName}`.trim()).join(', ')} – uzupełnij w Kadrach (cudzoziemiec bez PESEL: rodzaj i numer dokumentu w „Dane do ZUS”).`,
    )
  const noName = i.persons.filter(p => !p.lastName.trim() || !p.firstName.trim())
  if (noName.length) err.push('Każda osoba musi mieć imię i nazwisko.')
  return err
}

/** Deklaracja DRA płatnika rozliczającego także inne osoby (sumy z bloków III raportu RCA). */
export function buildDraEmployer(i: DraEmployerInput, idDokumentu = 1): string {
  const [y, m] = i.month.split('-')
  const t = employerTotals(i)
  const s = (f: (p: RcaPerson) => number) => round2(i.persons.reduce((a, p) => a + f(p), 0))
  const ubE = s(p => p.ub.emerytalna)
  const ubR = s(p => p.ub.rentowa)
  const ubC = s(p => p.ub.chorobowa)
  const ubW = s(p => p.ub.wypadkowa)
  const plE = s(p => p.pl.emerytalna)
  const plR = s(p => p.pl.rentowa)
  const plW = s(p => p.pl.wypadkowa)

  const I =
    el('p1', i.dueDay === 15 ? '3' : '6') +
    block('p2', el('p1', String(Math.min(99, Math.max(1, i.number ?? 1))).padStart(2, '0')) + el('p2', `${y}-${m}`))
  const III = el('p1', String(t.persons)) + el('p3', (Math.round(i.accidentRatePct * 100) / 100).toFixed(2))
  const IV =
    money('p1', ubE + plE) +
    money('p2', ubR + plR) +
    money('p3', ubE + plE + ubR + plR) +
    money('p4', ubE) +
    money('p5', ubR) +
    money('p6', ubE + ubR) +
    money('p7', plE) +
    money('p8', plR) +
    money('p9', plE + plR) +
    money('p19', ubC) +
    money('p20', ubW + plW) +
    money('p21', ubC + ubW + plW) +
    money('p22', ubC) +
    money('p23', ubW) +
    money('p24', ubC + ubW) +
    money('p26', plW) +
    money('p27', plW) +
    money('p37', t.social)
  const VI = money('p2', t.health) + money('p5', t.health) + money('p7', t.health)
  const VII = money('p1', t.fp) + money('p2', t.fgsp) + money('p3', t.fp + t.fgsp)
  const IX = money('p2', t.toPay)
  const V =
    t.deduct > 0
      ? money('p1', i.benefits?.sickness ?? 0) + money('p3', i.benefits?.accident ?? 0) + money('p5', t.deduct)
      : ''
  return (
    `<ZUSDRA id_dokumentu="${idDokumentu}">` +
    block('I', I) +
    block('II', payerBlock(i.payer)) +
    block('III', III) +
    block('IV', IV) +
    (V ? block('V', V) : '') +
    block('VI', VI) +
    block('VII', VII) +
    block('IX', IX) +
    block('XIII', el('p1', i.filledOn)) +
    '</ZUSDRA>'
  )
}

function zdrBlock(h: NonNullable<RcaPerson['zdr']>): string {
  return h.form === 'skala'
    ? el('p1', '1') + el('p2', amt(h.income)) + money('p3', h.base) + money('p4', h.amount)
    : h.form === 'liniowy'
      ? el('p5', '1') + el('p6', amt(h.income)) + money('p7', h.base) + money('p8', h.amount)
      : el('p12', '1') + el('p13', amt(h.income)) + money('p16', h.base) + money('p17', h.amount)
}

/** Raport ZUS RCA: blok III dla każdej osoby. */
export function buildRca(i: DraEmployerInput, idDokumentu = 2): string {
  const [y, m] = i.month.split('-')
  const III = i.persons
    .map((p, n) => {
      const A = el('p1', p.lastName.trim().slice(0, 31)) + el('p2', p.firstName.trim().slice(0, 22)) + idBlock(p)
      const social = ubSum(p) + plSum(p)
      const B =
        block('p1', el('p1', p.titleCode) + el('p2', p.pensionDigit ?? '0') + el('p3', p.disabilityDigit ?? '0')) +
        (p.overAnnualCap ? el('p2', '2') : '') +
        (p.workTime ? block('p3', el('p1', String(p.workTime.num)) + el('p2', String(p.workTime.den))) : '') +
        money('p4', p.pensionBase) +
        money('p5', p.sicknessBase) +
        money('p6', p.accidentBase) +
        money('p7', p.ub.emerytalna) +
        money('p8', p.ub.rentowa) +
        money('p9', p.ub.chorobowa) +
        money('p10', p.ub.wypadkowa) +
        money('p11', p.pl.emerytalna) +
        money('p12', p.pl.rentowa) +
        money('p14', p.pl.wypadkowa) +
        money('p28', p.ppkPayer ?? 0) +
        money('p29', social)
      const C = money('p1', p.healthBase) + money('p4', p.health)
      return (
        `<III id_bloku="${n + 1}">` +
        block('A', A) +
        block('B', B) +
        block('C', C) +
        (p.zdr ? block('E', zdrBlock(p.zdr)) : '') +
        '</III>'
      )
    })
    .join('')
  return (
    `<ZUSRCA id_dokumentu="${idDokumentu}">` +
    block(
      'I',
      block('p1', el('p1', String(Math.min(99, Math.max(1, i.number ?? 1))).padStart(2, '0')) + el('p2', `${y}-${m}`)),
    ) +
    block('II', payerBlock(i.payer)) +
    III +
    block('IV', el('p1', i.filledOn)) +
    '</ZUSRCA>'
  )
}

// Raport ZUS RSA: świadczenia i przerwy (zwolnienia lekarskie, urlopy bezpłatne)

export interface RsaEntry {
  lastName: string
  firstName: string
  pesel: string
  titleCode: string
  idType?: 'P' | '1' | '2'
  pensionDigit?: string
  disabilityDigit?: string
  /** kod świadczenia / przerwy, np. 331 */
  code: string
  from: string
  to: string
  /** liczba dni zasiłkowych – tylko świadczenia wypłacane przez płatnika */
  days?: number
  /** kwota – tylko świadczenia wypłacane przez płatnika */
  amount?: number
}

export function validateRsa(entries: RsaEntry[]): string[] {
  const noId = entries.filter(e => !idValid(e))
  return noId.length
    ? [
        `Brak PESEL w raporcie RSA: ${[...new Set(noId.map(e => `${e.firstName} ${e.lastName}`.trim()))].join(', ')} – uzupełnij w Kadrach.`,
      ]
    : []
}

export function buildRsa(
  i: { month: string; number?: number; payer: Payer; entries: RsaEntry[]; filledOn: string },
  idDokumentu = 3,
): string {
  const [y, m] = i.month.split('-')
  const III = i.entries
    .map((e, n) => {
      const A = el('p1', e.lastName.trim().slice(0, 31)) + el('p2', e.firstName.trim().slice(0, 22)) + idBlock(e)
      const B =
        block('p1', el('p1', e.titleCode) + el('p2', e.pensionDigit ?? '0') + el('p3', e.disabilityDigit ?? '0')) +
        el('p2', e.code) +
        el('p3', e.from) +
        el('p4', e.to) +
        (e.days ? el('p5', String(Math.min(999, e.days))) : '') +
        (e.amount && e.amount > 0 ? el('p6', amt(Math.min(99999.99, e.amount))) : '')
      return `<III id_bloku="${n + 1}">` + block('A', A) + block('B', B) + '</III>'
    })
    .join('')
  return (
    `<ZUSRSA id_dokumentu="${idDokumentu}">` +
    block(
      'I',
      block('p1', el('p1', String(Math.min(99, Math.max(1, i.number ?? 1))).padStart(2, '0')) + el('p2', `${y}-${m}`)),
    ) +
    block('II', payerBlock(i.payer)) +
    III +
    block('XI', el('p1', i.filledOn)) +
    '</ZUSRSA>'
  )
}
