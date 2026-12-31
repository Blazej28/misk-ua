import { APP_LOCALE } from '@/lib/country'
import { round2 } from '@/lib/utils'

/**
 * Czy starczy pieniędzy na rachunkach na płatności z najbliższych 7 i 30 dni. Zwykła reguła, bez SI:
 * saldo minus faktury zakupowe, podatki i ZUS oraz wypłaty z terminem w tym okresie. Wpłat od klientów nie liczymy,
 * bo nikt nie gwarantuje, że przyjdą na czas. Gdy salda nie ma albo jest stare, mówimy „nie wiadomo”.
 */

export const GAP_DAYS = [7, 30] as const
/** Saldo starsze niż tyle dni nie mówi nic o dzisiejszym stanie rachunku. */
export const BALANCE_MAX_AGE = 7
/** Starsze zaległości często są zapłacone, tylko nieoznaczone: nie straszymy nimi, podajemy je osobno. */
export const OVERDUE_MAX_AGE = 30

export type GapItem = { due: string | null; amount: number; kind: 'purchase' | 'tax' | 'salary' }
export type GapBalance = {
  /** null = żaden rachunek w złotych nie ma salda */
  amount: number | null
  at: string | null
  /** rachunki w złotych bez salda */
  missing: number
}
export type CashGap = {
  state: 'ok' | 'short' | 'unknown'
  balance: GapBalance
  /** suma do zapłaty i brakująca kwota w ciągu 7 i 30 dni (przy nieznanym saldzie brak = 0) */
  windows: { days: number; toPay: number; missing: number }[]
  /** pierwszy dzień, na który nie starczy (zaległe liczą się na dziś) */
  first: { date: string; toPay: number; missing: number; sameDay: boolean } | null
  /** faktury po terminie ponad 30 dni, niewliczone */
  oldOverdue: number
}

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

export function cashGap(balance: GapBalance, items: GapItem[], today: string): CashGap {
  const oldest = addDays(today, -OVERDUE_MAX_AGE)
  const last = addDays(today, GAP_DAYS[1])
  const old = (i: GapItem) => i.kind === 'purchase' && !!i.due && i.due < oldest
  const byDay = new Map<string, number>()
  for (const i of items) {
    if (!i.due || old(i) || i.due > last || !(i.amount > 0)) continue
    const day = i.due < today ? today : i.due
    byDay.set(day, (byDay.get(day) ?? 0) + i.amount)
  }
  const days = [...byDay].sort(([a], [b]) => a.localeCompare(b))
  const have = balance.amount ?? 0
  const known = balance.amount !== null && !!balance.at && balance.at >= addDays(today, -BALANCE_MAX_AGE)
  const gapOf = (toPay: number) => (known ? round2(Math.max(0, toPay - have)) : 0)
  const windows = GAP_DAYS.map(n => {
    const toPay = round2(days.filter(([d]) => d <= addDays(today, n)).reduce((s, [, v]) => s + v, 0))
    return { days: n, toPay, missing: gapOf(toPay) }
  })
  let first: CashGap['first'] = null
  let sum = 0
  for (const [index, [date, v]] of days.entries()) {
    sum = round2(sum + v)
    if (gapOf(sum) > 0) {
      first = { date, toPay: sum, missing: gapOf(sum), sameDay: index === 0 }
      break
    }
  }
  return {
    state: !known ? 'unknown' : first ? 'short' : 'ok',
    balance,
    windows,
    first,
    oldOverdue: items.filter(old).length,
  }
}

const zl = (n: number) =>
  `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2, useGrouping: true })} грн`
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(APP_LOCALE)

/** Wpis na listę „Dziś”; null = starczy albo w tym tygodniu nie ma nic do zapłaty. */
export function cashGapItem(g: CashGap, today: string): { text: string; evidence: string; urgent: boolean } | null {
  const [week, month] = g.windows
  if (g.state === 'unknown') {
    if (!week.toPay) return null
    return {
      text: `За 7 днів сплатити ${zl(week.toPay)}, невідомо, чи вистачить грошей`,
      evidence: g.balance.at ? `останній залишок від ${day(g.balance.at)}` : 'жоден рахунок не має залишку',
      urgent: false,
    }
  }
  if (!g.first) return null
  const { date, toPay, missing, sameDay } = g.first
  const near = date === today ? 'Сьогодні' : date === addDays(today, 1) ? 'Завтра' : null
  const when = near
    ? sameDay || near === 'Сьогодні'
      ? `${near} сплатити`
      : 'До завтра сплатити'
    : `До ${day(date)} сплатити`
  return {
    text: `${when} ${zl(toPay)}, на рахунку ${zl(g.balance.amount ?? 0)} – бракує ${zl(missing)}`,
    evidence: [
      `за 30 днів разом сплатити ${zl(month.toPay)}, без урахування оплат від клієнтів`,
      g.balance.missing ? `рахунки без залишку: ${g.balance.missing}` : '',
      g.oldOverdue ? `рахунки, прострочені понад ${OVERDUE_MAX_AGE} днів, не враховано: ${g.oldOverdue}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    urgent: date <= addDays(today, GAP_DAYS[0]),
  }
}
