/**
 * Pracownicy na budowach – czysta logika (bez bazy): odczyt wiadomości pracownika z WhatsAppa,
 * dopasowanie nazwy budowy, rodzaj zdjęcia, okresy historii i teksty odpowiedzi.
 *
 * Zasada od właściciela: liczy się budowa, którą pracownik NAPISZE. Przypisanie w aplikacji tylko
 * rozstrzyga remis (np. „Zielone” pasuje do dwóch budów). Wpis bez budowy nie jest rozliczany.
 */

import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { round2 } from '@/lib/utils'

export type WorkerKind = 'employee' | 'external' | 'subcontractor'
export type EntryKind = 'hours' | 'receipt' | 'problem' | 'progress' | 'note'
export type EntryStatus = 'new' | 'approved' | 'in_costs' | 'rejected' | 'resolved'
export type HistoryPeriod = 'day' | 'week' | 'month'

export const WORKER_KIND_LABEL: Record<WorkerKind, string> = {
  employee: 'Pracownik firmy',
  external: 'Zewnętrzny / nierejestrowany',
  subcontractor: 'Podwykonawca',
}

export const ENTRY_KIND_LABEL: Record<EntryKind, string> = {
  hours: 'Godziny',
  receipt: 'Rachunek',
  problem: 'Problem',
  progress: 'Postęp prac',
  note: 'Notatka',
}

export const ENTRY_STATUS_LABEL: Record<EntryStatus, string> = {
  new: 'Do weryfikacji',
  approved: 'Zaakceptowane',
  in_costs: 'W kosztach',
  rejected: 'Odrzucone',
  resolved: 'Rozwiązany',
}

export const isWorkerKind = (v: unknown): v is WorkerKind =>
  v === 'employee' || v === 'external' || v === 'subcontractor'
export const isEntryStatus = (v: unknown): v is EntryStatus => typeof v === 'string' && v in ENTRY_STATUS_LABEL

/** Tekst małymi literami bez polskich znaków i interpunkcji (do dopasowań). */
export function norm(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9.,:\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Dzisiejsza data w Polsce (YYYY-MM-DD). */
export function todayWarsaw(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// Odczyt wiadomości

export interface ParsedWork {
  /** Liczba godzin (0 < h ≤ 24) albo null */
  hours: number | null
  /** Dzień pracy (domyślnie dziś; „wczoraj”, „przedwczoraj”, „28.11”) */
  date: string
  /** Tekst bez godzin i daty (nazwa budowy + opis prac) */
  rest: string
}

const HOURS_RE = /(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:h\b|godz\w*|godzin\w*|hr?s?\b)/
const RANGE_RE = /\b(?:od\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(?:-|–|do)\s*(\d{1,2})(?:[:.](\d{2}))?\b(?!\s*[.,]\d)/

/** Godziny, dzień i reszta tekstu z wiadomości pracownika. */
export function parseWorkMessage(text: string, today: string): ParsedWork {
  let t = norm(text)
  let date = today
  let hours: number | null = null

  // Dzień
  if (/\bprzedwczoraj\b/.test(t)) {
    date = addDays(today, -2)
    t = t.replace(/\bprzedwczoraj\b/, ' ')
  } else if (/\bwczoraj\b/.test(t)) {
    date = addDays(today, -1)
    t = t.replace(/\bwczoraj\b/, ' ')
  } else {
    const m = t.match(/\b(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?\b(?!\s*(?:h\b|godz))/)
    if (m) {
      const d = Number(m[1])
      const mo = Number(m[2])
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
        let y = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : Number(today.slice(0, 4))
        let iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
        if (!m[3] && iso > today) {
          y -= 1
          iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
        }
        // Najwyżej 62 dni wstecz i nie w przyszłość
        if (iso <= today && iso >= addDays(today, -62)) {
          date = iso
          t = t.replace(m[0], ' ')
        }
      }
    }
    t = t.replace(/\bdzis(iaj)?\b/, ' ')
  }

  // Godziny: „8h”, „8,5 godz”, albo zakres „7-15”, „7:30-16”
  const h = t.match(HOURS_RE)
  if (h) {
    const v = Number(h[1].replace(',', '.'))
    if (v > 0 && v <= 24) {
      hours = round2(v)
      t = t.replace(h[0], ' ')
    }
  } else {
    const r = t.match(RANGE_RE)
    if (r) {
      const from = Number(r[1]) + Number(r[2] ?? 0) / 60
      const to = Number(r[3]) + Number(r[4] ?? 0) / 60
      if (Number(r[1]) <= 23 && Number(r[3]) <= 24 && to > from) {
        hours = round2(to - from)
        t = t.replace(r[0], ' ')
      }
    }
  }
  return { hours, date, rest: t.replace(/\s+/g, ' ').trim() }
}

/** „historia”, „moje godziny tydzień”, „ile mam godzin w tym miesiącu” → okres; null gdy to nie pytanie o historię. */
export function historyRequest(text: string): HistoryPeriod | null {
  const t = norm(text)
  if (
    !/^(historia|moje godziny|moja historia|ile mam|ile godzin|podsumowanie|suma)\b/.test(t) &&
    !/\bmoje godziny\b|\bmoja historia\b/.test(t)
  )
    return null
  if (/\bdzis|\bdzien\b|\bdzisiaj/.test(t)) return 'day'
  if (/\bmiesiac|\bmc\b/.test(t)) return 'month'
  return 'week'
}

export const isHelpRequest = (text: string) => /^(pomoc|help|\?|jak to dziala|instrukcja|co moge)\b/.test(norm(text))

// Dopasowanie budowy

export interface ProjectRef {
  id: string
  name: string
}

/** Słowa w nazwie budowy, które nic nie rozróżniają. */
const STOP = new Set([
  'budowa',
  'bud',
  'ul',
  'ulica',
  'os',
  'osiedle',
  'inwestycja',
  'projekt',
  'remont',
  'dom',
  'i',
  'w',
  'na',
  'z',
  'do',
  'sp',
  'zoo',
  'o.o',
  'nr',
])

function tokens(s: string): string[] {
  return norm(s)
    .split(/[\s.,:-]+/)
    .filter(w => w.length >= 2 && !STOP.has(w))
}

/** Słowo wiadomości pasuje do słowa nazwy (odmiana: „Zielone” ~ „Zielonym”, „Modlińska” ~ „Modlinskiej”). */
function wordMatch(msgWord: string, nameWord: string): boolean {
  if (msgWord === nameWord) return true
  if (/^\d+$/.test(nameWord) || /^\d+$/.test(msgWord)) return false
  const n = Math.min(msgWord.length, nameWord.length)
  if (n < 4) return false
  const stem = Math.max(4, n - 2)
  return msgWord.slice(0, stem) === nameWord.slice(0, stem)
}

export interface ProjectMatch {
  project: ProjectRef | null
  /** Kilka budów pasuje tak samo, a żadna nie jest przypisana – trzeba dopytać */
  ambiguous: ProjectRef[]
  /** Słowa wiadomości użyte do dopasowania (do wycięcia z opisu) */
  used: string[]
}

/**
 * Budowa wymieniona w wiadomości. Wynik: najwięcej pasujących słów nazwy (słowa z cyframi, np. „B”, „20”, liczą się
 * tylko razem z innym słowem). Remis rozstrzyga przypisanie pracownika; bez przypisania – dopytujemy.
 */
export function matchProject(text: string, projects: ProjectRef[], assignedIds: string[] = []): ProjectMatch {
  const msg = tokens(text)
  const scored = projects
    .map(p => {
      const nameWords = tokens(p.name)
      const used: string[] = []
      let strong = 0
      let weak = 0
      for (const nw of nameWords) {
        const hit = msg.find(mw => wordMatch(mw, nw))
        if (!hit) continue
        used.push(hit)
        if (nw.length >= 3 && !/^\d+$/.test(nw)) strong++
        else weak++
      }
      const score = strong === 0 ? 0 : strong * 10 + weak
      return { p, score, used }
    })
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score)
  if (!scored.length) return { project: null, ambiguous: [], used: [] }
  const best = scored.filter(s => s.score === scored[0].score)
  if (best.length === 1) return { project: best[0].p, ambiguous: [], used: best[0].used }
  const assigned = best.filter(s => assignedIds.includes(s.p.id))
  if (assigned.length === 1) return { project: assigned[0].p, ambiguous: [], used: assigned[0].used }
  return { project: null, ambiguous: best.map(s => s.p), used: [] }
}

/** Opis prac: reszta tekstu bez słów nazwy budowy. */
export function workDescription(rest: string, used: string[]): string | null {
  const drop = new Set(used)
  const words = rest.split(' ').filter(w => w && !drop.has(w) && !STOP.has(w))
  const out = words
    .join(' ')
    .replace(/^[\s,.:-]+|[\s,.:-]+$/g, '')
    .trim()
  return out ? out.slice(0, 500) : null
}

// Zdjęcia

/** Rodzaj zdjęcia z podpisu; null = podpis nic nie mówi (zdecyduje odczyt AI). */
export function photoKindFromCaption(text: string): EntryKind | null {
  const t = norm(text)
  if (/\b(rachun|paragon|faktur|zakup|kupil|koszt|zaplac|platnosc|kwit|wz)\w*/.test(t)) return 'receipt'
  if (
    /\b(problem|awari|uster|przeciek|cieknie|peknie|pekniec|zepsu|uszkodz|brak|blad|wada|zagroz|zalan|zalal)\w*/.test(t)
  )
    return 'problem'
  if (/\b(postep|gotowe|zrobione|skonczon|wykonan|stan|etap|zdjeci|foto|budowa)\w*/.test(t)) return 'progress'
  return null
}

// Historia i teksty

/** Zakres dat okresu historii (włącznie): dzień, bieżący tydzień od poniedziałku, bieżący miesiąc. */
export function periodRange(period: HistoryPeriod, today: string): { from: string; to: string; label: string } {
  if (period === 'day') return { from: today, to: today, label: `dziś (${plDate(today)})` }
  if (period === 'month') {
    const from = `${today.slice(0, 7)}-01`
    return { from, to: today, label: `${MONTHS[Number(today.slice(5, 7)) - 1]} ${today.slice(0, 4)}` }
  }
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7 // pon = 0
  const from = addDays(today, -dow)
  return { from, to: today, label: `tydzień ${plDate(from)}–${plDate(today)}` }
}

const MONTHS = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
]

export const plDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`

export const fmtHours = (h: number) =>
  `${Number.isInteger(h) ? h : h.toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })} h`

export interface HistoryRow {
  project_name: string | null
  hours: number | null
  kind: EntryKind
}

/** Odpowiedź na „historia”: godziny wg budów + liczba zdjęć/rachunków. */
export function formatHistory(label: string, rows: HistoryRow[]): string {
  const byProject = new Map<string, number>()
  let unassigned = 0
  let other = 0
  for (const r of rows) {
    if (r.kind !== 'hours') {
      other++
      continue
    }
    if (!r.project_name) {
      unassigned += Number(r.hours) || 0
      continue
    }
    byProject.set(r.project_name, (byProject.get(r.project_name) ?? 0) + (Number(r.hours) || 0))
  }
  const total = [...byProject.values()].reduce((s, h) => s + h, 0)
  const lines = [`Twoje godziny – ${label}:`]
  if (!byProject.size) lines.push('brak zapisanych godzin')
  for (const [name, h] of [...byProject.entries()].sort((a, b) => b[1] - a[1]))
    lines.push(`• ${name} – ${fmtHours(round2(h))}`)
  if (byProject.size) lines.push(`Razem: ${fmtHours(round2(total))}`)
  if (unassigned)
    lines.push(
      `⚠️ ${fmtHours(round2(unassigned))} bez budowy – nie są liczone. Odpisz nazwą budowy, żeby je przypisać.`,
    )
  if (other) lines.push(`Zdjęcia i rachunki: ${other}`)
  return lines.join('\n')
}

export function workerHelp(companyName: string, projects: string[]): string {
  const list = projects.length ? `\nTwoje budowy: ${projects.slice(0, 5).join(', ')}` : ''
  return [
    `MiSKa – ${companyName}. Co możesz wysłać:`,
    '• godziny: nazwa budowy + godziny + co robiłeś, np. „Zielone 8h wylewka” (albo „wczoraj Zielone 7-15 tynki”)',
    '• zdjęcie z podpisem: nazwa budowy + „rachunek”, „problem” albo „postęp”',
    '• „historia”, „historia dziś” albo „historia miesiąc” – Twoje godziny',
    'Zdjęcie zapisuję bez odpisywania. Piszę tylko wtedy, gdy czegoś brakuje.',
    'Bez nazwy budowy wpis nie jest rozliczany.' + list,
  ].join('\n')
}

/**
 * Szacunkowa kwota za godziny (godziny × stawka). To NIE jest oficjalne wynagrodzenie ani koszt:
 * oficjalne kwoty ustalają Kadry (pracownicy) albo faktura podwykonawcy wg wcześniejszych ustaleń.
 * Zaakceptowane godziny są tylko podpowiedzią: dodatek do wypłaty albo kwota do faktury podwykonawcy.
 */
export function laborCost(hours: number | null, rate: number | null): number | null {
  if (!hours || rate === null || rate === undefined) return null
  return round2(Number(hours) * Number(rate))
}

/** Do czego służy podpowiedź z zaakceptowanych godzin, zależnie od rodzaju pracownika. */
export function hintTarget(kind: WorkerKind): string {
  return kind === 'employee' ? 'podpowiedź do wypłaty (Kadry)' : 'podpowiedź do faktury podwykonawcy'
}
