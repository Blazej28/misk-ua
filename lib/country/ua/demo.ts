/**
 * Pomocnicze funkcje dem MiSK Україна (lib/demo): fikcyjne identyfikatory i IBAN,
 * transliteracja do adresów e-mail, płace i zobowiązania podatkowe wg kalendarza UA.
 */
import crypto from 'crypto'
import { fakeEdrpou, fakeRnokpp } from './fake-ids'
import {
  ESV_MIN_MONTHLY_UAH_2026,
  ESV_RATE,
  FOP_GROUPS_2026,
  MILITARY_LEVY_SALARY_RATE,
  PDFO_RATE,
} from './stawki-2026'
import { UA_TAX_KIND_INFO, uaPaymentsBetween, type UaDeadline, type UaTaxProfile } from './calendar'

const round2 = (n: number) => Math.round(n * 100) / 100

/** Losowy fikcyjny ЄДРПОУ (firma demo ТОВ). */
export const randomEdrpou = () => fakeEdrpou(crypto.randomInt(0, 1_000_000))
/** Losowy fikcyjny РНОКПП (firma demo ФОП). */
export const randomRnokpp = (female = false) => fakeRnokpp(crypto.randomInt(0, 1_000_000), female)

/** ІПН platnika ПДВ (12 cyfr). Dla osoby prawnej: 7 pierwszych cyfr ЄДРПОУ + kod + 1; tu tylko format. */
export function fakeVatIpn(taxId: string): string {
  return (taxId.replace(/\D/g, '') + '000000000000').slice(0, 10) + '26'
}

/** Fikcyjny IBAN UA: MFO 000000 (taki bank nie istnieje), poprawna suma kontrolna. */
export function fakeUaIban(): string {
  const bban =
    '000000' + String(crypto.randomInt(0, 1e9)).padStart(9, '0') + String(crypto.randomInt(0, 1e9)).padStart(10, '0')
  const num = bban + '3010' + '00' // U=30, A=10
  let rem = 0
  for (const ch of num) rem = (rem * 10 + Number(ch)) % 97
  return 'UA' + String(98 - rem).padStart(2, '0') + bban
}

const TRANSLIT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'h',
  ґ: 'g',
  д: 'd',
  е: 'e',
  є: 'ie',
  ж: 'zh',
  з: 'z',
  и: 'y',
  і: 'i',
  ї: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ь: '',
  ю: 'iu',
  я: 'ia',
  "'": '',
  '’': '',
}

/** Transliteracja (uproszczona, wg tabeli КМУ 2010) – do adresów e-mail w demo. */
export function uaTranslit(s: string): string {
  return s
    .toLowerCase()
    .split('')
    .map(ch => TRANSLIT[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9.@-]/g, '')
}

/** Wynagrodzenie brutto → ПДФО 18%, військовий збір 5%, do wypłaty, ЄСВ pracodawcy 22% (nie mniej niż minimum). */
export function uaPayroll(gross: number) {
  const pdfo = round2(gross * PDFO_RATE)
  const military = round2(gross * MILITARY_LEVY_SALARY_RATE)
  const esv = Math.max(round2(gross * ESV_RATE), ESV_MIN_MONTHLY_UAH_2026)
  return { pdfo, military, esv, net: round2(gross - pdfo - military) }
}

export interface UaDemoFigures {
  /** Przychód netto (bez ПДВ) wg miesięcy 'YYYY-MM' */
  income: Map<string, number>
  /** ПДВ należny – ПДВ naliczony wg miesięcy */
  vat: Map<string, number>
  /** Suma płac brutto miesięcznie (0 = brak pracowników) */
  payrollGross: number
}

export interface UaDemoObligation {
  month: string
  tax_type: string
  amount: number
  due_date: string
  notes: string
  paid: boolean
}

/** Kwota płatności z kalendarza dla danych firmy demo. */
function amountFor(p: UaTaxProfile, d: UaDeadline, f: UaDemoFigures): number {
  const quarterIncome = (period: string) => {
    const [y, q] = period.split('-Q').map(Number)
    let s = 0
    for (let k = 1; k <= 3; k++) s += f.income.get(`${y}-${String((q - 1) * 3 + k).padStart(2, '0')}`) ?? 0
    return s
  }
  switch (d.kind) {
    case 'single_tax': {
      if (p.kind !== 'fop') return 0
      const r = FOP_GROUPS_2026[p.group].singleTax
      if (r.kind === 'max_monthly_uah') return r.value
      if (r.kind === 'rate') return round2(quarterIncome(d.period) * (p.vatPayer ? r.vatPayerValue : r.value))
      return 0
    }
    case 'military_fop': {
      if (p.kind !== 'fop') return 0
      const r = FOP_GROUPS_2026[p.group].militaryLevy
      return r.kind === 'monthly_uah' ? r.value : round2(quarterIncome(d.period) * r.value)
    }
    case 'esv_self':
      return round2(ESV_MIN_MONTHLY_UAH_2026 * 3)
    case 'vat':
      return Math.max(0, Math.round(f.vat.get(d.period) ?? 0))
    case 'salary_pdfo': {
      const r = uaPayroll(f.payrollGross)
      return f.payrollGross ? round2(r.pdfo + r.military) : 0
    }
    case 'esv_salary':
      return f.payrollGross ? round2(f.payrollGross * ESV_RATE) : 0
  }
}

/**
 * Zobowiązania do Panelu klienta / biura: terminy z ostatnich `backDays` dni (zapłacone)
 * i najbliższych `aheadDays` dni (do zapłaty).
 */
export function uaDemoObligations(
  p: UaTaxProfile,
  today: string,
  f: UaDemoFigures,
  backDays = 60,
  aheadDays = 50,
): UaDemoObligation[] {
  const shift = (n: number) =>
    new Date(new Date(today + 'T12:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10)
  return uaPaymentsBetween(p, shift(-backDays), shift(aheadDays))
    .map(d => {
      const amount = amountFor(p, d, f)
      const period = d.period.includes('-Q')
        ? `${d.period.slice(-1)} кв. ${d.period.slice(0, 4)}`
        : `${d.period.slice(5, 7)}.${d.period.slice(0, 4)}`
      return {
        month: d.period.includes('-Q')
          ? `${d.period.slice(0, 4)}-${String(Number(d.period.slice(-1)) * 3).padStart(2, '0')}`
          : d.period,
        tax_type: UA_TAX_KIND_INFO[d.kind].obligation,
        amount,
        due_date: d.due,
        notes: `${d.label} за ${period}`,
        paid: d.due < today,
      }
    })
    .filter(o => o.amount > 0)
}
