/**
 * Okno „Nowa wiadomość” w Poczcie: odbiorcy jako kafelki, szablony, szkic i wolne terminy z kalendarza.
 * Czyste funkcje (bez Reacta i bez bazy) – testy w tests/mail-compose-core.test.ts.
 */

export interface Recipient {
  /** adres e-mail (małe litery bez spacji) albo tekst wpisany, którego nie da się rozpoznać */
  address: string
  name: string
  valid: boolean
}

const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i

export const isEmail = (v: string) => EMAIL.test(v.trim())

/** „Jan Kowalski <jan@firma.pl>”, „jan@firma.pl”, „"Kowalski, Jan" <jan@firma.pl>” → kafelek. */
export function parseRecipient(raw: string): Recipient | null {
  const s = raw
    .trim()
    .replace(/^[,;]+|[,;]+$/g, '')
    .trim()
  if (!s) return null
  const m = s.match(/^(.*)<([^<>]+)>\s*$/)
  if (m) {
    const address = m[2].trim().toLowerCase()
    const name = m[1]
      .trim()
      .replace(/^"(.*)"$/, '$1')
      .trim()
    return { address, name, valid: isEmail(address) }
  }
  const address = s.replace(/^mailto:/i, '').toLowerCase()
  return { address, name: '', valid: isEmail(address) }
}

/** Tekst z przecinkami / średnikami / nowymi liniami (np. wklejona lista) → kafelki bez powtórzeń. */
export function parseRecipients(text: string): Recipient[] {
  const parts: string[] = []
  let cur = ''
  let quoted = false
  let angle = false
  for (const ch of text) {
    if (ch === '"') quoted = !quoted
    if (ch === '<') angle = true
    if (ch === '>') angle = false
    if (!quoted && !angle && (ch === ',' || ch === ';' || ch === '\n')) {
      parts.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  parts.push(cur)
  // „jan@a.pl ola@b.pl” (adresy oddzielone spacją) – też rozdzielamy
  const out: Recipient[] = []
  for (const p of parts) {
    const t = p.trim()
    if (!t) continue
    const words = t.split(/\s+/)
    const pieces = !t.includes('<') && words.length > 1 && words.every(isEmail) ? words : [t]
    for (const piece of pieces) {
      const r = parseRecipient(piece)
      if (r && !out.some(o => o.address === r.address)) out.push(r)
    }
  }
  return out
}

/** Kafelki → tekst do wysyłki („Jan Kowalski <jan@firma.pl>, ola@firma.pl”). */
export function formatRecipients(list: Recipient[]): string {
  return list
    .map(r => {
      // serwer dzieli listę po przecinkach i średnikach, więc w nazwie ich nie zostawiamy
      const name = r.name
        .replace(/[,;"<>]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
      return name && r.valid ? `${name} <${r.address}>` : r.address
    })
    .join(', ')
}

/** Krótka nazwa na kafelek: imię i nazwisko albo część adresu przed @. */
export const chipLabel = (r: Recipient) => r.name || r.address

// ---------- Szablony ----------

export interface MailTemplate {
  id: string
  name: string
  subject: string
  text: string
}

/** Szablon zapisany w bazie (GET /api/poczta/szablony): prywatny osoby albo firmowy (shared). */
export interface StoredTemplate extends MailTemplate {
  shared: boolean
  canDelete: boolean
}

/** Dane z „Zapisz jako szablon” → poprawny szablon albo null (pusta treść). */
export function cleanTemplateInput(b: Record<string, unknown>): { name: string; subject: string; text: string } | null {
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '')
  const subject = str(b.subject, 300).trim()
  const text = str(b.text, 20000).replace(/\s+$/, '')
  if (!text.trim()) return null
  const name = (str(b.name, 80).trim() || templateName(subject, text)).slice(0, 80)
  return name ? { name, subject, text } : null
}

/** Nazwa szablonu z tematu albo pierwszej linii treści. */
export function templateName(subject: string, text: string): string {
  const first = subject.trim() || text.trim().split('\n')[0] || ''
  return first.length > 48 ? `${first.slice(0, 47)}…` : first
}

/** Wstawienie szablonu: temat tylko gdy pusty, treść przed stopką/cytatem (na początek). */
export function applyTemplate(
  draft: { subject: string; text: string },
  t: MailTemplate,
): { subject: string; text: string } {
  const body = draft.text.trim() ? `${t.text.trimEnd()}\n\n${draft.text.replace(/^\n+/, '')}` : t.text
  return { subject: draft.subject.trim() ? draft.subject : t.subject, text: body }
}

// ---------- Wolne terminy z kalendarza ----------

export interface BusyRange {
  start: Date
  end: Date
}

export interface FreeSlot {
  /** RRRR-MM-DD (dzień w strefie firmy) */
  date: string
  /** GG:MM */
  start: string
  end: string
}

const pad = (n: number) => String(n).padStart(2, '0')
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const toTime = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`

/**
 * Wolne okienka w dni robocze (pn–pt) między `dayStart` a `dayEnd`.
 * `days` – kolejne daty (RRRR-MM-DD); `busy` – zajęte godziny danego dnia w minutach od północy (strefa firmy).
 * Na dzień najwyżej `perDay` propozycji, razem `max`; godziny zaczynają się o pełnej albo pół godzinie.
 */
export function freeSlots(
  days: string[],
  busyByDay: Record<string, { from: number; to: number }[]>,
  opts: {
    dayStart?: string
    dayEnd?: string
    minutes?: number
    perDay?: number
    max?: number
    notBefore?: number
  } = {},
): FreeSlot[] {
  const dayStart = toMin(opts.dayStart ?? '09:00')
  const dayEnd = toMin(opts.dayEnd ?? '17:00')
  const len = opts.minutes ?? 60
  const perDay = opts.perDay ?? 2
  const max = opts.max ?? 6
  const out: FreeSlot[] = []
  days.forEach((date, i) => {
    if (out.length >= max) return
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay()
    if (wd === 0 || wd === 6) return
    const busy = [...(busyByDay[date] ?? [])].sort((a, b) => a.from - b.from)
    // pierwszy dzień: nie wcześniej niż za godzinę od teraz
    let t = Math.max(dayStart, i === 0 && opts.notBefore !== undefined ? opts.notBefore : dayStart)
    t = Math.ceil(t / 30) * 30
    let found = 0
    while (t + len <= dayEnd && found < perDay && out.length < max) {
      const clash = busy.find(b => b.from < t + len && b.to > t)
      if (clash) {
        t = Math.ceil(clash.to / 30) * 30
        continue
      }
      out.push({ date, start: toTime(t), end: toTime(t + len) })
      found++
      // druga propozycja tego dnia: inna pora (co najmniej 2 godziny później)
      t += Math.max(len, 120)
    }
  })
  return out
}

/** Zajęte przedziały → minuty w danym dniu (wydarzenie przez północ przycinamy do dnia). */
export function busyMinutes(
  ranges: { date: string; start: string; endDate: string; end: string }[],
): Record<string, { from: number; to: number }[]> {
  const out: Record<string, { from: number; to: number }[]> = {}
  for (const r of ranges) {
    const from = toMin(r.start)
    const to = r.endDate > r.date ? 24 * 60 : toMin(r.end)
    ;(out[r.date] ??= []).push({ from, to })
    if (r.endDate > r.date) (out[r.endDate] ??= []).push({ from: 0, to: toMin(r.end) })
  }
  return out
}

/** Tekst do wstawienia w treść maila. */
export function slotsText(slots: FreeSlot[], locale: string, intro: string, minutesLabel?: string): string {
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
  const lines = slots.map(s => `• ${fmt.format(new Date(`${s.date}T12:00:00Z`))}, ${s.start}–${s.end}`)
  return [intro, ...lines, ...(minutesLabel ? [minutesLabel] : [])].join('\n')
}
