/**
 * Kalendarz podatkowy Ukrainy: terminy płatności (сплата) dla ФОП i ТОВ.
 *
 * Zasady (Податковий кодекс, stan 2026):
 * - ФОП 1–2 групи: єдиний податок i військовий збір авансом до 20 числа поточного місяця.
 * - ФОП 3 групи: єдиний податок i ВЗ протягом 10 днів після граничного строку квартальної декларації
 *   (декларація – 40 днів після кварталу, сплата – 50 днів після кварталу).
 * - ЄСВ ФОП „за себе”: щоквартально до 20 числа місяця, наступного за кварталом.
 * - ПДВ (місячний період): декларація до 20 числа наступного місяця, сплата – 10 днів після 20 числа (30 числа).
 * - Зарплата: ПДФО і ВЗ у день виплати, ЄСВ роботодавця – до 20 числа наступного місяця.
 * Gdy termin wypada w sobotę lub niedzielę, przechodzi na najbliższy dzień roboczy (п. 49.20 ПКУ).
 * W stanie wojennym święta nie są dniami wolnymi, więc przesuwamy tylko weekendy.
 */
import type { FopGroup } from './stawki-2026'

export type UaTaxProfile =
  | { kind: 'fop'; group: FopGroup; vatPayer: boolean; employees: boolean }
  | { kind: 'tov'; vatPayer: boolean; employees: boolean }

/** Rodzaj płatności. Kod `obligation` to typ w tabeli tax_obligations (nazwy tabel i typów jak w PL). */
export type UaTaxKind = 'single_tax' | 'military_fop' | 'esv_self' | 'vat' | 'salary_pdfo' | 'esv_salary'

export const UA_TAX_KIND_INFO: Record<
  UaTaxKind,
  { label: string; obligation: 'PIT' | 'OTHER' | 'ZUS' | 'VAT' | 'PIT4' }
> = {
  single_tax: { label: 'Єдиний податок', obligation: 'PIT' },
  military_fop: { label: 'Військовий збір ФОП', obligation: 'OTHER' },
  esv_self: { label: 'ЄСВ за себе', obligation: 'ZUS' },
  vat: { label: 'ПДВ', obligation: 'VAT' },
  salary_pdfo: { label: 'ПДФО і військовий збір із зарплати', obligation: 'PIT4' },
  esv_salary: { label: 'ЄСВ із зарплати', obligation: 'ZUS' },
}

export interface UaDeadline {
  kind: UaTaxKind
  /** Termin płatności YYYY-MM-DD (po przesunięciu z weekendu) */
  due: string
  /** Okres, za który się płaci: 'YYYY-MM' (miesiąc) albo 'YYYY-Qn' (kwartał) */
  period: string
  label: string
}

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)
export const addDays = (d: string, n: number) =>
  new Date(new Date(d + 'T12:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10)

/** Sobota/niedziela → poniedziałek. */
export function nextWorkingDay(d: string): string {
  const wd = new Date(d + 'T12:00:00Z').getUTCDay()
  return wd === 6 ? addDays(d, 2) : wd === 0 ? addDays(d, 1) : d
}

/** Ostatni dzień kwartału, w którym jest miesiąc m (1–12). */
const quarterEnd = (y: number, m: number) => {
  const qm = Math.ceil(m / 3) * 3
  return iso(y, qm + 1, 0)
}

/**
 * Terminy płatności przypadające w danym miesiącu kalendarzowym (y, m = 1–12).
 * Zwraca też okres, za który się płaci.
 */
export function uaPaymentsDueIn(p: UaTaxProfile, y: number, m: number): UaDeadline[] {
  const out: UaDeadline[] = []
  const push = (kind: UaTaxKind, day: string, period: string) =>
    out.push({ kind, due: nextWorkingDay(day), period, label: UA_TAX_KIND_INFO[kind].label })
  const prev = new Date(Date.UTC(y, m - 2, 1))
  const py = prev.getUTCFullYear()
  const pm = prev.getUTCMonth() + 1
  const prevPeriod = `${py}-${pad(pm)}`

  if (p.kind === 'fop') {
    if (p.group === 1 || p.group === 2) {
      push('single_tax', iso(y, m, 20), `${y}-${pad(m)}`)
      push('military_fop', iso(y, m, 20), `${y}-${pad(m)}`)
    }
    // ЄСВ за себе: в місяці після кварталу (січень, квітень, липень, жовтень)
    if ([1, 4, 7, 10].includes(m)) push('esv_self', iso(y, m, 20), `${py}-Q${Math.ceil(pm / 3)}`)
    // ФОП 3 групи: 50 днів після кварталу (для кварталу, що закінчився ~2 місяці тому)
    if (p.group === 3) {
      for (const back of [1, 2, 3]) {
        const qd = new Date(Date.UTC(y, m - 1 - back, 1))
        const qy = qd.getUTCFullYear()
        const qmo = qd.getUTCMonth() + 1
        if (qmo % 3 !== 0) continue
        const due = addDays(quarterEnd(qy, qmo), 50)
        if (due.slice(0, 7) === `${y}-${pad(m)}`) {
          const period = `${qy}-Q${qmo / 3}`
          push('single_tax', due, period)
          push('military_fop', due, period)
        }
      }
    }
  }
  if (p.vatPayer) {
    // Декларація до 20 числа за попередній місяць, сплата +10 днів; шукаємо період, чий строк сплати в цьому місяці
    for (const back of [1, 2]) {
      const d = new Date(Date.UTC(y, m - 1 - back, 1))
      const vy = d.getUTCFullYear()
      const vm = d.getUTCMonth() + 1
      // 10 dni liczone od 20. dnia, także gdy sama deklaracja przechodzi z weekendu na poniedziałek
      // (za maj 2026: deklaracja 22.06, zapłata 30.06)
      const due = addDays(iso(vy, vm + 1, 20), 10)
      if (nextWorkingDay(due).slice(0, 7) === `${y}-${pad(m)}`) push('vat', due, `${vy}-${pad(vm)}`)
    }
  }
  if (p.employees) {
    // Зарплата за попередній місяць виплачується до 7 числа; ПДФО і ВЗ – у день виплати
    push('salary_pdfo', iso(y, m, 7), prevPeriod)
    push('esv_salary', iso(y, m, 20), prevPeriod)
  }
  return out.sort((a, b) => a.due.localeCompare(b.due))
}

/** Terminy płatności w przedziale dat [from, to] (włącznie). */
export function uaPaymentsBetween(p: UaTaxProfile, from: string, to: string): UaDeadline[] {
  const out: UaDeadline[] = []
  let y = Number(from.slice(0, 4))
  let m = Number(from.slice(5, 7))
  const endKey = to.slice(0, 7)
  for (let guard = 0; guard < 60; guard++) {
    for (const d of uaPaymentsDueIn(p, y, m)) if (d.due >= from && d.due <= to) out.push(d)
    if (`${y}-${pad(m)}` >= endKey) break
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out
}
