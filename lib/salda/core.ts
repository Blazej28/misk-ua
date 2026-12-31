/**
 * Potwierdzenia sald z kontrahentami (UA: ст. 10 Закону № 996-XIV, Положення про інвентаризацію № 879): kogo prosić
 * o potwierdzenie, porównanie z saldem z prośby kontrahenta i teksty pism. Bez importów serwerowych.
 *
 * Kto dostaje pismo: wierzyciel prosi dłużnika o potwierdzenie NALEŻNOŚCI. Zobowiązania,
 * należności sporne i wątpliwe, publicznoprawne oraz od osób bez ksiąg rachunkowych sprawdza się z dokumentami.
 * Saldo zerowe potwierdza się, gdy obroty w roku były istotne (praktyka, nie wprost przepis).
 */

import { APP_LOCALE } from '@/lib/country'
import { synthetic } from '@/lib/gl/chart'
import type { SettlementItem } from '@/lib/gl/settlements'
import { round2 } from '@/lib/utils'

export type BalanceSource = 'ksiegi' | 'faktury'
export type BalanceGroup = 'wyslij' | 'zerowe' | 'zobowiazania' | 'dokumenty'
export type OutStatus = 'sent' | 'printed' | 'agreed' | 'disagreed'

export const GROUP_LABEL: Record<BalanceGroup, string> = {
  wyslij: 'Надіслати',
  zerowe: 'Нульове сальдо',
  zobowiazania: 'Лише наші борги',
  dokumenty: 'Перевірити за документами',
}
export const GROUP_HINT: Record<BalanceGroup, string> = {
  wyslij: 'Контрагенти, які винні вам гроші. Їхнє сальдо звіряють раз на рік перед річною звітністю.',
  zerowe:
    'Усе оплачено. Звірка має сенс за великих або частих оборотів протягом року: таких контрагентів позначаємо «варто надіслати».',
  zobowiazania:
    'Гроші винні ви. Лист надсилати не потрібно: сальдо перевіряють за рахунками, а про звірку зазвичай просить постачальник.',
  dokumenty: 'Особи без коду та державні органи. Ці сальдо не підтверджують листом, а порівнюють з документами.',
}

export interface PartyBalance {
  partyKey: string
  name: string
  nip: string | null
  address: string | null
  email: string | null
  receivable: number
  payable: number
  /** dodatnie = kontrahent jest nam winien */
  net: number
  /** obroty sprzedaży do kontrahenta w roku, do wybranego dnia */
  turnover: number
  docs: number
  maxOverdue: number
  group: BalanceGroup
  /** saldo zerowe z istotnymi obrotami */
  recommended: boolean
  items: SettlementItem[]
}

/** Konta rozrachunków z kontrahentami: 20x i 24x (bez podatków, ZUS i pracowników – 22x, 23x). */
export const isTradeAccount = (n: string) => /^2[04]/.test(synthetic(n))

const PUBLIC =
  /(податков|митниц|казначейськ|пенсійн\S* фонд|\bдпс\b|\bгу дпс|міськ\S* рад|сільськ\S* рад|селищн\S* рад|державн\S* служб)/i

/** Istotne obroty przy saldzie zerowym: co najmniej 5% rocznej sprzedaży albo 12 dokumentów w roku. */
const SHARE = 0.05
const MANY_DOCS = 12

/** Salda kontrahentów z podziałem na grupy. `items` razem z pozycjami już rozliczonymi (dla sald zerowych). */
export function partyBalances(
  items: SettlementItem[],
  contacts: Map<string, { email: string | null; address: string | null }> = new Map(),
): PartyBalance[] {
  const m = new Map<string, PartyBalance>()
  for (const i of items) {
    if (i.partyKey === 'name:') continue // zapis bez kontrahenta
    let p = m.get(i.partyKey)
    if (!p) {
      const c = contacts.get(i.partyKey)
      p = {
        partyKey: i.partyKey,
        name: i.name,
        nip: i.nip,
        address: c?.address ?? null,
        email: c?.email ?? null,
        receivable: 0,
        payable: 0,
        net: 0,
        turnover: 0,
        docs: 0,
        maxOverdue: 0,
        group: 'zerowe',
        recommended: false,
        items: [],
      }
      m.set(i.partyKey, p)
    }
    if (i.doc && synthetic(i.account) === '201' && i.original > 0) {
      p.turnover = round2(p.turnover + i.original)
      p.docs++
    }
    if (i.remaining <= 0.004) continue
    p.items.push(i)
    if (i.direction === 1) {
      p.receivable = round2(p.receivable + i.remaining)
      p.maxOverdue = Math.max(p.maxOverdue, i.daysOverdue)
    } else p.payable = round2(p.payable + i.remaining)
  }
  const all = [...m.values()]
  const total = all.reduce((s, p) => s + p.turnover, 0)
  for (const p of all) {
    p.net = round2(p.receivable - p.payable)
    if (!p.nip || PUBLIC.test(p.name)) p.group = 'dokumenty'
    else if (p.receivable > 0) p.group = 'wyslij'
    else if (p.payable > 0) p.group = 'zobowiazania'
    else {
      p.group = 'zerowe'
      p.recommended = p.turnover > 0 && (p.docs >= MANY_DOCS || p.turnover >= total * SHARE)
    }
  }
  return all.sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || b.turnover - a.turnover)
}

/** Dzień, na który zwykle potwierdza się saldo: do marca 31 grudnia, potem koniec poprzedniego miesiąca. */
export function defaultBalanceDate(today: string): string {
  const [y, m] = today.split('-').map(Number)
  if (m <= 3) return `${y - 1}-12-31`
  return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10)
}

/** Inwentaryzację rozrachunków przed roczną sprawozdawczością robi się w ostatnim kwartale. */
export const inLegalWindow = (onDate: string) => onDate.slice(5) >= '10-01'

/** Saldo z prośby kontrahenta przeliczone na nasz znak (dodatnie = kontrahent jest nam winien). */
export type TheirSide = 'zero' | 'they_owe' | 'we_owe'
export const theirNet = (side: TheirSide, amount: number) =>
  side === 'zero' ? 0 : round2(side === 'they_owe' ? Math.abs(amount) : -Math.abs(amount))

export function compareBalance(ours: number, theirs: number) {
  const diff = round2(theirs - ours)
  return { agreed: Math.abs(diff) < 0.005, diff }
}

export const zl = (v: number) =>
  `${Math.abs(v).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
export const plDay = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')

/** Saldo słowami, z punktu widzenia naszej firmy (`we`) – do pisma, które podpisujemy. */
export function balanceSentence(net: number): string {
  if (Math.abs(net) < 0.005) return 'сальдо становить 0,00 грн, взаємної заборгованості немає'
  return net > 0
    ? `сальдо становить ${zl(net)} на нашу користь (ваш борг перед нами)`
    : `сальдо становить ${zl(net)} на вашу користь (наш борг перед вами)`
}

/** Wiersze pieczątki na odpowiedzi. */
export function stampLines(p: {
  agreed: boolean
  net: number
  onDate: string
  verifiedAt: string
  by: string
  number: string
}) {
  return {
    head: 'ПЕРЕВІРЕНО У ПРОГРАМІ MiSK',
    result: !p.agreed
      ? 'САЛЬДО НЕ ЗБІГАЄТЬСЯ'
      : Math.abs(p.net) < 0.005
        ? 'НУЛЬОВЕ САЛЬДО – БОРГІВ НЕМАЄ'
        : 'САЛЬДО ЗБІГАЄТЬСЯ',
    rows: [
      `Сальдо станом на ${plDay(p.onDate)}: ${zl(p.net)}`,
      `Перевірено ${plDay(p.verifiedAt)}: ${p.by}`,
      `№ ${p.number}`,
    ],
  }
}

export const REPLY_DAYS = 14

/** Prośba bez odpowiedzi po 14 dniach. */
export const awaitingTooLong = (r: { status: string; sent_at: string | null }, today: string) =>
  (r.status === 'sent' || r.status === 'printed') &&
  !!r.sent_at &&
  Date.parse(today) - Date.parse(r.sent_at.slice(0, 10)) > REPLY_DAYS * 86_400_000

export function requestEmail(p: { company: string; onDate: string; net: number; number: string }) {
  return {
    subject: `Звірка розрахунків станом на ${plDay(p.onDate)} – ${p.company}`,
    body:
      `Добрий день!\n\nУ зв’язку з інвентаризацією розрахунків просимо підтвердити сальдо станом на ${plDay(p.onDate)}. ` +
      `За нашими записами ${balanceSentence(p.net)}.\n\n` +
      `Лист № ${p.number} з переліком документів – у вкладенні. Просимо надіслати підписаний талон протягом ${REPLY_DAYS} днів, достатньо відповісти на цей лист. ` +
      `Якщо сальдо не збігається, вкажіть суму за вашими записами та документи, яких бракує.\n\nЗ повагою\n${p.company}`,
  }
}

export function replyEmail(p: { company: string; onDate: string; net: number; number: string; agreed: boolean }) {
  return {
    subject: `Відповідь: звірка розрахунків станом на ${plDay(p.onDate)} – ${p.company}`,
    body:
      `Добрий день!\n\n` +
      (p.agreed
        ? `Підтверджуємо сальдо станом на ${plDay(p.onDate)}. За нашими записами ${balanceSentence(p.net)}.`
        : `Ми перевірили сальдо станом на ${plDay(p.onDate)}, і воно не збігається з нашими записами. За ними ${balanceSentence(p.net)}. Просимо з’ясувати різницю.`) +
      `\n\nЛист № ${p.number} – у вкладенні.\n\nЗ повагою\n${p.company}`,
  }
}
