/**
 * Stawki VAT zgodne ze strukturą FA(3) (pole P_12 pozycji faktury).
 * Każda stawka wie, do którego pola podsumowania (P_13_x / P_14_x) trafia.
 */

export type VatRateCode =
  /** MiSK Україна: ПДВ 20/14/7/0 i „без ПДВ” (неплатник ПДВ, np. ФОП 1–2 групи) */
  | '20'
  | '14'
  | '0'
  | 'bez'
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
  /** Procedura OSS: stawka kraju konsumenta, np. 'OSS 19' (pole P_12_XII) */
  | `OSS ${string}`

export interface VatRateDef {
  code: VatRateCode
  /** Etykieta w formularzu */
  label: string
  /** Stawka procentowa używana do liczenia podatku */
  percent: number
  /** Numer grupy podsumowania FA(3): P_13_<group> (i P_14_<group> dla stawek z podatkiem) */
  group: '1' | '2' | '3' | '4' | '5' | '6_1' | '6_2' | '6_3' | '7' | '8' | '9' | '10' | '11'
  /** Czy pozycja z tą stawką niesie kwotę podatku */
  taxed: boolean
  /** Krótki opis dla użytkownika */
  hint?: string
}

export const VAT_RATES: VatRateDef[] = [
  // MiSK Україна: stawki ukraińskie na początku listy (grupy FA(3) nie mają tu znaczenia)
  { code: '20', label: '20%', percent: 20, group: '1', taxed: true },
  { code: '14', label: '14%', percent: 14, group: '2', taxed: true },
  { code: '0', label: '0%', percent: 0, group: '6_1', taxed: false },
  { code: 'bez', label: 'без ПДВ', percent: 0, group: '7', taxed: false, hint: 'Продавець не є платником ПДВ' },
  { code: '23', label: '23%', percent: 23, group: '1', taxed: true },
  { code: '8', label: '8%', percent: 8, group: '2', taxed: true },
  { code: '5', label: '5%', percent: 5, group: '3', taxed: true },
  { code: '0 KR', label: '0% (kraj)', percent: 0, group: '6_1', taxed: false, hint: 'Sprzedaż krajowa ze stawką 0%' },
  {
    code: '0 WDT',
    label: '0% WDT',
    percent: 0,
    group: '6_2',
    taxed: false,
    hint: 'Wewnątrzwspólnotowa dostawa towarów',
  },
  { code: '0 EX', label: '0% eksport', percent: 0, group: '6_3', taxed: false, hint: 'Eksport towarów' },
  {
    code: 'zw',
    label: 'звільнено від ПДВ',
    percent: 0,
    group: '7',
    taxed: false,
    hint: 'Операції, звільнені від оподаткування (ст. 197 ПКУ)',
  },
  {
    code: 'np I',
    label: 'не обʼєкт ПДВ',
    percent: 0,
    group: '8',
    taxed: false,
    hint: 'Операції, що не є обʼєктом оподаткування (ст. 196 ПКУ)',
  },
  {
    code: 'np II',
    label: 'np (usługi art. 100 ust. 1 pkt 4)',
    percent: 0,
    group: '9',
    taxed: false,
    hint: 'Usługi dla podatnika z UE, rozliczane przez nabywcę',
  },
  {
    code: 'marza',
    label: 'marża (procedura marży)',
    percent: 0,
    group: '11',
    taxed: false,
    hint: 'Sprzedaż w procedurze marży: bez wykazywania VAT na fakturze',
  },
  {
    code: 'oo',
    label: 'oo (odwrotne obciążenie)',
    percent: 0,
    group: '10',
    taxed: false,
    hint: 'Podatek rozlicza nabywca',
  },
  { code: '22', label: '22% (dawna)', percent: 22, group: '1', taxed: true },
  { code: '7', label: '7% (dawna)', percent: 7, group: '2', taxed: true },
  { code: '4', label: '4% (ryczałt taxi)', percent: 4, group: '4', taxed: true },
  { code: '3', label: '3% (ryczałt taxi)', percent: 3, group: '4', taxed: true },
]

/** MiSK Україна: stawki ПДВ w formularzu (ст. 193, 196, 197 ПКУ); polskie stawki tylko przy starych dokumentach. */
const UA_FORM_CODES = ['20', '14', '7', '0', 'zw', 'np I', 'bez']
export const COMMON_VAT_RATES = UA_FORM_CODES.map(c => VAT_RATES.find(r => r.code === c)!)

const BY_CODE = new Map(VAT_RATES.map(r => [r.code, r]))

const OSS_CODE = /^OSS (\d{1,2}(?:\.\d{1,2})?)$/

/** Stawka procedury OSS (sprzedaż B2C do konsumenta z UE wg stawki jego kraju): kod 'OSS <procent>'. */
export function ossRateCode(percent: number): VatRateCode {
  return `OSS ${Math.round(percent * 100) / 100}` as VatRateCode
}

/** Procent stawki OSS albo null, gdy to nie jest stawka OSS. */
export function ossPercent(code: string | null | undefined): number | null {
  const m = OSS_CODE.exec(String(code ?? '').trim())
  if (!m) return null
  const p = Number(m[1])
  return p > 0 && p <= 100 ? p : null
}

export function isOssRate(code: string | null | undefined): boolean {
  return ossPercent(code) !== null
}

export function getVatRate(code: string): VatRateDef {
  const p = ossPercent(code)
  if (p !== null) {
    const label = `${String(p).replace('.', ',')}% OSS`
    return {
      code: ossRateCode(p),
      label,
      percent: p,
      group: '5',
      taxed: true,
      hint: 'Procedura OSS: VAT kraju konsumenta',
    }
  }
  return BY_CODE.get(code as VatRateCode) ?? BY_CODE.get('20')!
}

export function isVatRateCode(code: string): code is VatRateCode {
  return BY_CODE.has(code as VatRateCode) || isOssRate(code)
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
  {
    type: 'ustawa',
    basis: 'art. 43 ust. 1 pkt 36 ustawy o VAT',
    label: 'Najem lokali mieszkalnych na cele mieszkaniowe',
  },
]
