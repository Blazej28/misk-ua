// „Dziś” biura w nowym układzie: jedna kolejka spraw wszystkich klientów. Zadania są te same co w „Moim dniu” (core.ts),
// tu są pilność, stan, filtry w adresie strony i podział na strony (bez Reacta i bazy).
import { dueWindowEnd } from '@/lib/tax/deadlines'
import { type DayTask, type DayTaskKind, KIND_LABEL } from './core'

export type QueueDue = 'pilne' | 'tydzien' | 'bez-terminu'
export type QueueState = 'biuro' | 'klient'
export interface QueueFilter {
  /** id firmy */
  firma: string
  /** id osoby albo 'brak' (klient bez opiekuna) */
  osoba: string
  termin: QueueDue | ''
  stan: QueueState | ''
  typ: DayTaskKind | ''
  strona: number
}
export type Owner = { id: string; name: string }

export const QUEUE_PAGE = 25
export const NO_OWNER = 'brak'
export const DUE_LABEL: Record<QueueDue, string> = {
  pilne: 'Dziś i po terminie',
  tydzien: 'Najbliższe 5 dni roboczych',
  'bez-terminu': 'Bez terminu',
}
export const STATE_LABEL: Record<QueueState, string> = { biuro: 'Do zrobienia w biurze', klient: 'Czeka na klienta' }

/** Po czyjej stronie jest ruch: zaległa zapłata i nieodesłane dokumenty czekają na klienta. */
export const taskState = (t: DayTask): QueueState => (t.kind === 'unpaid' || t.kind === 'missing' ? 'klient' : 'biuro')

export const isUrgent = (t: DayTask, today: string) => !!t.due && t.due <= today

/** Kto się tym zajmuje: osoba z zadania, a przy sprawach klienta jego opiekun z Tablicy statusów. */
export function ownerOf(t: DayTask, owners: Record<string, Owner>): Owner | null {
  if (t.assignee_id) return { id: t.assignee_id, name: t.assignee_name ?? 'osoba spoza biura' }
  return (t.company_id && owners[t.company_id]) || null
}

const DUES = Object.keys(DUE_LABEL)
const STATES = Object.keys(STATE_LABEL)
export function parseFilter(params: URLSearchParams): QueueFilter {
  const one = <T extends string>(key: string, allowed: string[]) => {
    const v = params.get(key) ?? ''
    return (allowed.includes(v) ? v : '') as T | ''
  }
  const page = Number(params.get('strona'))
  return {
    firma: params.get('firma') ?? '',
    osoba: params.get('osoba') ?? '',
    termin: one<QueueDue>('termin', DUES),
    stan: one<QueueState>('stan', STATES),
    typ: one<DayTaskKind>('typ', Object.keys(KIND_LABEL)),
    strona: Number.isInteger(page) && page > 1 ? page : 1,
  }
}

/** Filtr → adres (puste pola pominięte), żeby powrót z karty klienta trafił w to samo miejsce kolejki. */
export function filterQuery(f: QueueFilter): string {
  const p = new URLSearchParams()
  for (const k of ['firma', 'osoba', 'termin', 'stan', 'typ'] as const) if (f[k]) p.set(k, f[k])
  if (f.strona > 1) p.set('strona', String(f.strona))
  return p.toString()
}

export function filterQueue(
  tasks: DayTask[],
  f: QueueFilter,
  ctx: { today: string; owners: Record<string, Owner> },
): DayTask[] {
  if (!tasks.length) return tasks
  const week = dueWindowEnd(ctx.today)
  return tasks.filter(t => {
    if (f.firma && t.company_id !== f.firma) return false
    if (f.typ && t.kind !== f.typ) return false
    if (f.stan && taskState(t) !== f.stan) return false
    if (f.termin === 'pilne' && !isUrgent(t, ctx.today)) return false
    if (f.termin === 'tydzien' && !(t.due && t.due > ctx.today && t.due <= week)) return false
    if (f.termin === 'bez-terminu' && t.due) return false
    if (f.osoba) {
      const o = ownerOf(t, ctx.owners)
      if (f.osoba === NO_OWNER ? !!o : o?.id !== f.osoba) return false
    }
    return true
  })
}

/** Strona listy; numer spoza zakresu (np. po załatwieniu spraw) daje ostatnią stronę. `total` to zawsze pełna liczba. */
export function pageOf<T>(rows: T[], page: number, size = QUEUE_PAGE) {
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const current = Math.min(Math.max(1, page), pages)
  const start = (current - 1) * size
  const items = rows.slice(start, start + size)
  return {
    items,
    page: current,
    pages,
    total: rows.length,
    from: items.length ? start + 1 : 0,
    to: start + items.length,
  }
}
