/**
 * Stawki VAT zgodne ze strukturą FA(3) (pole P_12 pozycji faktury).
 * Każda stawka wie, do którego pola podsumowania (P_13_x / P_14_x) trafia.
 */

export type VatRateCode =
  | '23'
  | '22'
  | '8'
  | '7'
  | '5'
  | '4'
  | '3'
  | '0 KR'
  | '0 WDT'
  | '0 EX'
  | 'zw'
  | 'oo'
  | 'np I'
  | 'np II'
  | 'marza'

export interface VatRateDef {
  code: VatRateCode
  /** Etykieta w formularzu */
  label: string
  /** Stawka procentowa używana do liczenia podatku */
  percent: number
  /** Numer grupy podsumowania FA(3): P_13_<group> (i P_14_<group> dla stawek z podatkiem) */
  group: '1' | '2' | '3' | '4' | '6_1' | '6_2' | '6_3' | '7' | '8' | '9' | '10' | '11'
  /** Czy pozycja z tą stawką niesie kwotę podatku */
  taxed: boolean
  /** Krótki opis dla użytkownika */
  hint?: string
}

export const VAT_RATES: VatRateDef[] = [
  { code: '23', label: '23%', percent: 23, group: '1', taxed: true },
  { code: '8', label: '8%', percent: 8, group: '2', taxed: true },
  { code: '5', label: '5%', percent: 5, group: '3', taxed: true },
  { code: '0 KR', label: '0% (kraj)', percent: 0, group: '6_1', taxed: false, hint: 'Sprzedaż krajowa ze stawką 0%' },
  { code: '0 WDT', label: '0% WDT', percent: 0, group: '6_2', taxed: false, hint: 'Wewnątrzwspólnotowa dostawa towarów' },
  { code: '0 EX', label: '0% eksport', percent: 0, group: '6_3', taxed: false, hint: 'Eksport towarów' },
  { code: 'zw', label: 'zw (zwolnione)', percent: 0, group: '7', taxed: false, hint: 'Wymaga podstawy zwolnienia' },
  { code: 'np I', label: 'np (poza krajem)', percent: 0, group: '8', taxed: false, hint: 'Niepodlegające opodatkowaniu w kraju' },
  {
    code: 'np II',
    label: 'np (usługi art. 100 ust. 1 pkt 4)',
    percent: 0,
    group: '9',
    taxed: false,
    hint: 'Usługi dla podatnika z UE, rozliczane przez nabywcę',
  },
  { code: 'marza', label: 'marża (procedura marży)', percent: 0, group: '11', taxed: false, hint: 'Sprzedaż w procedurze marży: bez wykazywania VAT na fakturze' },
  { code: 'oo', label: 'oo (odwrotne obciążenie)', percent: 0, group: '10', taxed: false, hint: 'Podatek rozlicza nabywca' },
  { code: '22', label: '22% (dawna)', percent: 22, group: '1', taxed: true },
  { code: '7', label: '7% (dawna)', percent: 7, group: '2', taxed: true },
  { code: '4', label: '4% (ryczałt taxi)', percent: 4, group: '4', taxed: true },
  { code: '3', label: '3% (ryczałt taxi)', percent: 3, group: '4', taxed: true },
]

/** Stawki pokazywane domyślnie w formularzu (bez dawnych i taxi). */
export const COMMON_VAT_RATES = VAT_RATES.filter(r => !['22', '7', '4', '3'].includes(r.code))

const BY_CODE = new Map(VAT_RATES.map(r => [r.code, r]))

export function getVatRate(code: string): VatRateDef {
  return BY_CODE.get(code as VatRateCode) ?? BY_CODE.get('23')!
}

export function isVatRateCode(code: string): code is VatRateCode {
  return BY_CODE.has(code as VatRateCode)
}

/** Rodzaj podstawy zwolnienia: P_19A ustawa, P_19B dyrektywa, P_19C inna. */
export type ExemptionType = 'ustawa' | 'dyrektywa' | 'inna'

export const EXEMPTION_PRESETS: { type: ExemptionType; basis: string; label: string }[] = [
  { type: 'ustawa', basis: 'art. 113 ust. 1 ustawy o VAT', label: 'Zwolnienie podmiotowe (limit sprzedaży)' },
  { type: 'ustawa', basis: 'art. 43 ust. 1 pkt 37 ustawy o VAT', label: 'Usługi ubezpieczeniowe' },
  { type: 'ustawa', basis: 'art. 43 ust. 1 pkt 38 ustawy o VAT', label: 'Usługi finansowe (kredyty, pożyczki)' },
  { type: 'ustawa', basis: 'art. 43 ust. 1 pkt 18 ustawy o VAT', label: 'Usługi medyczne' },
  { type: 'ustawa', basis: 'art. 43 ust. 1 pkt 26 ustawy o VAT', label: 'Usługi edukacyjne' },
  { type: 'ustawa', basis: 'art. 43 ust. 1 pkt 10 ustawy o VAT', label: 'Dostawa budynków' },
  { type: 'ustawa', basis: 'art. 43 ust. 1 pkt 36 ustawy o VAT', label: 'Najem lokali mieszkalnych na cele mieszkaniowe' },
]
