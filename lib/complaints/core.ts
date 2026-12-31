import { round2 } from '@/lib/utils'

/**
 * Gwarancje i reklamacje towaru sprzedanego klientom – część czysta (bez bazy).
 * Terminy (UA): Закон України «Про захист прав споживачів» № 1023-XII, ст. 8
 * - usunięcie wady na koszt sprzedawcy w 14 dni od żądania,
 * - wymagania można zgłaszać w okresie gwarancji, a gdy jej nie ma – przez 2 lata od wydania towaru,
 * - zwrot pieniędzy najpóźniej w 7 dni.
 * Brak odpowiedzi nie oznacza uznania reklamacji (inaczej niż w Polsce).
 */

export const MODULE_KEY = 'complaints' as const

export const STATUSES = ['new', 'review', 'supplier', 'accepted', 'rejected', 'closed'] as const
export type ComplaintStatus = (typeof STATUSES)[number]
export const STATUS_LABEL: Record<ComplaintStatus, string> = {
  new: 'Nowa',
  review: 'Sprawdzamy',
  supplier: 'U dostawcy / producenta',
  accepted: 'Uznana',
  rejected: 'Odrzucona',
  closed: 'Zakończona',
}
export const isStatus = (v: unknown): v is ComplaintStatus => STATUSES.includes(v as ComplaintStatus)

export const BASES = ['consumer', 'guarantee', 'business'] as const
export type ComplaintBasis = (typeof BASES)[number]
export const BASIS_LABEL: Record<ComplaintBasis, string> = {
  consumer: 'Konsument: towar niezgodny z umową',
  guarantee: 'Gwarancja',
  business: 'Firma: rękojmia',
}
export const isBasis = (v: unknown): v is ComplaintBasis => BASES.includes(v as ComplaintBasis)

export const REMEDIES = ['repair', 'replacement', 'price_cut', 'refund'] as const
export type Remedy = (typeof REMEDIES)[number]
export const REMEDY_LABEL: Record<Remedy, string> = {
  repair: 'Naprawa',
  replacement: 'Wymiana na nowy',
  price_cut: 'Obniżenie ceny',
  refund: 'Zwrot pieniędzy',
}
export const isRemedy = (v: unknown): v is Remedy => REMEDIES.includes(v as Remedy)

export const RESPONSE_DAYS = 14

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)

/** Domyślny termin odpowiedzi: 14 dni od otrzymania (tyle ustawa daje na naprawę; to podpowiedź). */
export const defaultRespondBy = (receivedOn: string) => addDays(receivedOn, RESPONSE_DAYS)

/** Koniec dwuletniej odpowiedzialności sprzedawcy wobec konsumenta. */
export function liabilityEnd(purchasedOn: string | null): string | null {
  if (!purchasedOn) return null
  const [y, m, d] = purchasedOn.split('-').map(Number)
  // 29 lutego + 2 lata = 28 lutego
  const last = new Date(Date.UTC(y + 2, m, 0)).getUTCDate()
  return `${y + 2}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

export interface Deadline {
  state: 'answered' | 'answered_late' | 'overdue' | 'soon' | 'ok' | 'none'
  daysLeft: number
}

/** Stan terminu odpowiedzi klientowi. Liczy się data odpowiedzi, a nie zmiana statusu. */
export function responseDeadline(
  c: { respond_by: string | null; answered_on: string | null; status: ComplaintStatus },
  today: string,
): Deadline {
  if (c.answered_on)
    return { state: c.respond_by && c.answered_on > c.respond_by ? 'answered_late' : 'answered', daysLeft: 0 }
  if (!c.respond_by || c.status === 'closed') return { state: 'none', daysLeft: 0 }
  const daysLeft = daysBetween(today, c.respond_by)
  return { state: daysLeft < 0 ? 'overdue' : daysLeft <= 3 ? 'soon' : 'ok', daysLeft }
}

export function deadlineText(d: Deadline, _basis?: ComplaintBasis): string {
  if (d.state === 'answered') return 'odpowiedź wysłana'
  if (d.state === 'answered_late') return 'odpowiedź po terminie'
  if (d.state === 'none') return ''
  if (d.state === 'overdue') return 'termin minął'
  if (d.daysLeft === 0) return 'ostatni dzień na odpowiedź'
  return d.daysLeft === 1 ? 'został 1 dzień' : `zostało ${d.daysLeft} dni`
}

export const complaintNumber = (seq: number, year: number) => `RK/${seq}/${year}`

export interface ReplyInput {
  status: ComplaintStatus
  basis: ComplaintBasis
  number: string
  received_on: string
  product: string
  demand: Remedy | null
  resolution: Remedy | null
  amount: number | null
  decision_note: string | null
}

const money = (n: number) =>
  `${round2(n)
    .toFixed(2)
    .replace('.', ',')
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} грн`

/** Akapity pisma z odpowiedzią na reklamację; null, gdy decyzji jeszcze nie ma. */
export function replyParagraphs(c: ReplyInput): string[] | null {
  if (c.status !== 'accepted' && c.status !== 'rejected') return null
  const [y, m, d] = c.received_on.split('-')
  const out = [`Щодо рекламації ${c.number} від ${d}.${m}.${y}, товар: ${c.product}.`]
  if (c.status === 'accepted') {
    out.push('Повідомляємо, що ми визнаємо рекламацію.')
    if (c.resolution) {
      const text: Record<Remedy, string> = {
        repair: 'Товар відремонтуємо за наш рахунок.',
        replacement: 'Товар замінимо на новий за наш рахунок.',
        price_cut: `Зменшуємо ціну${c.amount ? ` на ${money(c.amount)}` : ''} і повернемо цю суму протягом 7 днів.`,
        refund: `Повернемо сплачену ціну${c.amount ? ` ${money(c.amount)}` : ''} протягом 7 днів після повернення товару.`,
      }
      out.push(text[c.resolution])
    }
  } else out.push('Повідомляємо, що ми не визнаємо рекламацію.')
  if (c.decision_note) out.push(`Обґрунтування: ${c.decision_note}`)
  return out
}
