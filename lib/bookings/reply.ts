/**
 * Rozpoznanie odpowiedzi klienta na propozycję terminów (bez AI; testy: tests/bookings.test.ts).
 * Zasada: wybieramy termin tylko wtedy, gdy odpowiedź wskazuje DOKŁADNIE jeden z zaproponowanych.
 * Gdy pasuje kilka albo nic nie wiadomo – „unclear” (prosimy klienta o doprecyzowanie albo pytamy AI).
 * Słowa (dni tygodnia, tak/nie itd.) są w texts.ts – jedyny plik różny w PL/SK/UA.
 */
import { normalizeSearchText } from '@/lib/search-text'
import { addDays, localDay, todayLocal } from '@/lib/przechowalnia/core'
import { matchesPreference, type Preference, type Slot } from './core'
import { W } from './texts'

export type ReplyIntent =
  | { kind: 'pick'; index: number }
  | { kind: 'prefer'; preference: Preference }
  | { kind: 'decline' }
  | { kind: 'cancel' }
  | { kind: 'confirm' }
  | { kind: 'unclear'; candidates?: number[] }

const norm = (s: string) => normalizeSearchText(s.replace(/['’ʼ`]/g, ''))
const tokens = (s: string) =>
  norm(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** Słowo pasuje do wzorca: krótkie (≤3 znaki) dokładnie, dłuższe jako początek słowa. */
function hit(tok: string, pattern: string): boolean {
  const p = norm(pattern)
  return p.length <= 3 ? tok === p : tok.startsWith(p)
}
const hasAny = (toks: string[], list: readonly string[]) => toks.some(t => list.some(p => hit(t, p)))
/** Fraza z kilku słów (np. „inny termin”, „po południu”). */
const hasPhrase = (text: string, list: readonly string[]) => list.some(p => ` ${norm(text)} `.includes(` ${norm(p)}`))

export interface Criteria {
  ordinal: number | null
  preference: Preference
  any: boolean
  yes: boolean
  no: boolean
  cancel: boolean
  reschedule: boolean
}

/** Wyciąga z tekstu: numer opcji, dzień, datę, godzinę, „po/przed”, tak/nie, odwołanie, zmianę terminu. */
export function readCriteria(text: string, optionCount: number, now = new Date()): Criteria {
  const raw = norm(text)
  const toks = tokens(text)
  const p: Preference = {}
  let ordinal: number | null = null
  const skip = new Set<number>()

  // godzina z dwukropkiem albo kropką (14:30, 10.00); kropka z minutami 00/15/30/45 to godzina, inaczej data (12.12)
  const tm = raw.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b(?![.:]\d)/)
  if (tm && (raw[tm.index! + tm[1].length] === ':' || ['00', '15', '30', '45'].includes(tm[2]))) {
    p.time = `${tm[1].padStart(2, '0')}:${tm[2]}`
  } else {
    const dm = raw.match(/\b([0-3]?\d)[./]([01]?\d)(?:[./](\d{2,4}))?\b/)
    if (dm) {
      const day = Number(dm[1])
      const month = Number(dm[2])
      if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
        const today = todayLocal(now)
        let year = Number(today.slice(0, 4))
        const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
        if (candidate < addDays(today, -7)) year++
        p.date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      }
    }
  }

  // „po 15”, „przed 12”, „od 14”, „do 11”
  toks.forEach((t, i) => {
    const n = Number(toks[i + 1])
    if (!Number.isInteger(n) || n < 5 || n > 22) return
    if (W.after.some(w => hit(t, w))) {
      p.timeFrom = `${String(n).padStart(2, '0')}:00`
      skip.add(i + 1)
    } else if (W.before.some(w => hit(t, w))) {
      p.timeTo = `${String(n).padStart(2, '0')}:00`
      skip.add(i + 1)
    }
  })
  if (hasPhrase(text, W.morning)) p.timeTo = p.timeTo ?? '12:00'
  if (hasPhrase(text, W.afternoon)) p.timeFrom = p.timeFrom ?? '12:00'

  // liczebniki porządkowe („pierwszy”, „drugi”) – sprawdzane przed dniami tygodnia (czwarty ≠ czwartek)
  const ordinalTok = new Set<number>()
  toks.forEach((t, i) => {
    const k = W.ordinals.findIndex(list => list.some(w => norm(w) === t))
    if (k >= 0) {
      ordinal = k + 1
      ordinalTok.add(i)
    }
  })
  // dzień tygodnia, dziś, jutro
  toks.forEach((t, i) => {
    if (ordinalTok.has(i)) return
    const k = W.weekdays.findIndex(list => list.some(w => hit(t, w)))
    if (k >= 0) p.weekday = k
    if (W.today.some(w => hit(t, w))) p.date = todayLocal(now)
    if (W.tomorrow.some(w => hit(t, w))) p.date = addDays(todayLocal(now), 1)
  })
  // same liczby: 1..n = numer opcji; 5..22 = godzina („o 10”, „10tej”)
  if (!p.time) {
    toks.forEach((t, i) => {
      if (skip.has(i)) return
      const m = t.match(/^(\d{1,2})([^\d].*)?$/)
      if (!m || (p.date && raw.match(/\d[./]\d/))) return
      const n = Number(m[1])
      const prevHour = i > 0 && W.at.some(w => hit(toks[i - 1], w))
      if (!prevHour && n >= 1 && n <= optionCount && !m[2]) ordinal = ordinal ?? n
      else if (n >= 5 && n <= 22) p.time = String(n).padStart(2, '0')
    })
  }

  const any = Object.values(p).some(v => v !== undefined && v !== null)
  return {
    ordinal,
    preference: p,
    any,
    yes: hasAny(toks, W.yes),
    no: hasAny(toks, W.no) || hasPhrase(text, W.noPhrases),
    cancel: hasAny(toks, W.cancel),
    reschedule: hasAny(toks, W.reschedule) || hasPhrase(text, W.reschedulePhrases),
  }
}

/** Odpowiedź na propozycję: który termin (indeks w slots), inny termin, odmowa albo niejasne. */
export function interpretReply(text: string, slots: Slot[], now = new Date()): ReplyIntent {
  if (!text.trim()) return { kind: 'unclear' }
  const c = readCriteria(text, slots.length, now)
  if (c.cancel && !c.any && c.ordinal === null) return { kind: 'cancel' }
  if (c.ordinal !== null && !c.any && !c.no) {
    return c.ordinal >= 1 && c.ordinal <= slots.length ? { kind: 'pick', index: c.ordinal - 1 } : { kind: 'unclear' }
  }
  if (c.any) {
    const matching = slots.map((s, i) => (matchesPreference(s, c.preference) ? i : -1)).filter(i => i >= 0)
    // „nie środa, może czwartek?” – przeczenie z kryterium: nie zgadujemy
    if (c.no)
      return matching.length === slots.length || !matching.length
        ? { kind: 'prefer', preference: c.preference }
        : { kind: 'unclear', candidates: matching }
    if (c.ordinal !== null) {
      const i = c.ordinal - 1
      return matching.includes(i) ? { kind: 'pick', index: i } : { kind: 'unclear', candidates: matching }
    }
    if (matching.length === 1) return { kind: 'pick', index: matching[0] }
    if (matching.length > 1) return { kind: 'unclear', candidates: matching }
    return { kind: 'prefer', preference: c.preference }
  }
  if (c.reschedule) return { kind: 'prefer', preference: {} }
  if (c.no) return { kind: 'decline' }
  if (c.yes) return slots.length === 1 ? { kind: 'pick', index: 0 } : { kind: 'unclear' }
  return { kind: 'unclear' }
}

/** Odpowiedź na wiadomość o umówionej wizycie (przypomnienie): potwierdzenie, odwołanie, zmiana terminu. */
export function interpretAppointmentReply(
  text: string,
  now = new Date(),
): { kind: 'confirm' } | { kind: 'cancel' } | { kind: 'prefer'; preference: Preference } | { kind: 'unclear' } {
  const c = readCriteria(text, 0, now)
  if (c.cancel) return { kind: 'cancel' }
  if (c.reschedule || (c.any && !c.yes)) return { kind: 'prefer', preference: c.preference }
  if (c.yes && !c.no) return { kind: 'confirm' }
  return { kind: 'unclear' }
}

/** Dzień wizyty z punktu widzenia klienta: „dziś”, „jutro” albo data – do ustalenia, czy preferencja jest w przyszłości. */
export function isFuturePreference(p: Preference, now = new Date()): boolean {
  return !p.date || p.date >= localDay(now.toISOString())
}
