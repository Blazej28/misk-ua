import { CONTRACT_REMINDER_DAYS } from '@/lib/hr/attendance/reminder-days'
import { LEX, RT, workTimeText } from './register-texts'

/**
 * Rejestr umów pracowniczych i aneksów (tabela hr_contract_register) – logika wspólna dla PL, SK i UA.
 *
 * Status zapisany:  draft (projekt) → to_sign (zatwierdzona, do podpisania) → signed (skan / ręczne oznaczenie)
 *                    albo terminated (rozwiązana przed końcem).
 * Status pokazywany: projekt, do podpisania, podpisana (zacznie obowiązywać), obowiązująca, wygasająca (≤ 30 dni
 *                    do końca), zakończona – liczony z dat, więc nie wymaga crona.
 * Zasada: wygenerowana umowa nigdy nie staje się podpisana sama – tylko skan albo ręczne oznaczenie przez osobę z Kadr.
 */

export type StoredStatus = 'draft' | 'to_sign' | 'signed' | 'terminated'
export type ShownStatus = 'draft' | 'to_sign' | 'signed' | 'active' | 'expiring' | 'ended'
export const SHOWN_STATUSES: ShownStatus[] = ['draft', 'to_sign', 'signed', 'active', 'expiring', 'ended']
export type RegisterKind = 'civil_law' | 'employment_contract'
export type EmploymentKind = 'trial' | 'fixed' | 'indefinite'
export const EXPIRING_DAYS = CONTRACT_REMINDER_DAYS.month

/** Dane umowy zbierane w panelu albo w rozmowie (to samo, co pola generatora). */
export interface ContractParams {
  number?: string
  contract_date?: string | null
  place?: string
  representative?: string
  start?: string | null
  end?: string | null
  /** true = świadomie bez daty końca (czas nieokreślony) */
  indefinite?: boolean
  employment_kind?: EmploymentKind
  position?: string
  work_time?: string
  workplace?: string
  salary?: number | null
  hourly_rate?: number | null
  /** zlecenie za minimalną stawkę (tylko PL) */
  minimum_rate?: boolean
  subject?: string
  payment?: 'cash' | 'transfer'
  payment_days?: number
  /** dane osoby podane w rozmowie, gdy brakuje ich w kartotece */
  pesel?: string
  address?: string
  /** aneks: od kiedy obowiązuje */
  effective?: string | null
}

export interface RegisterRowLike {
  status: StoredStatus | string
  start_date?: string | null
  end_date?: string | null
  terminated_at?: string | null
}

const DAY = 86_400_000
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY)

/** Status do pokazania (z dat). */
export function shownStatus(r: RegisterRowLike, today: string): ShownStatus {
  if (r.status === 'draft') return 'draft'
  if (r.status === 'to_sign') return 'to_sign'
  if (r.status === 'terminated') return 'ended'
  const end = r.terminated_at || r.end_date || null
  if (end && end < today) return 'ended'
  if (r.start_date && r.start_date > today) return 'signed'
  if (end && days(today, end) <= EXPIRING_DAYS) return 'expiring'
  return 'active'
}

export const statusLabel = (s: ShownStatus) => RT.status[s]

/** Czego brakuje w projekcie umowy (klucze RT.fields), w kolejności pytań. */
export function missingFor(kind: RegisterKind | null, p: ContractParams, worker: { pesel?: string | null; address?: string | null } | null): string[] {
  const out: string[] = []
  if (!worker) out.push('worker')
  if (!p.start) out.push('start')
  const indefinite = p.indefinite || p.employment_kind === 'indefinite'
  if (!p.end && !indefinite) out.push('period')
  if (kind === 'employment_contract') {
    if (!p.position?.trim()) out.push('position')
    if (!(Number(p.salary) > 0)) out.push('salary')
    if (!p.work_time?.trim()) out.push('work_time')
    if (!p.workplace?.trim()) out.push('workplace')
  } else if (kind === 'civil_law') {
    if (!(Number(p.hourly_rate) > 0) && !(RT.minimumRateAllowed && p.minimum_rate)) out.push('hourly_rate')
  }
  if (worker && !worker.pesel && !p.pesel) out.push('pesel')
  if (worker && !worker.address && !p.address) out.push('address')
  return out
}

/** Czego brakuje w aneksie. */
export function missingForAnnex(p: ContractParams): string[] {
  const out: string[] = []
  if (!p.effective) out.push('effective')
  if (!annexHasChange(p)) out.push('change')
  return out
}

export const annexHasChange = (p: ContractParams) =>
  !!(p.position?.trim() || Number(p.salary) > 0 || Number(p.hourly_rate) > 0 || p.work_time?.trim() || p.workplace?.trim() || p.end || p.indefinite)

export const fieldList = (keys: string[]) => keys.map(k => RT.fields[k] ?? k).join(', ')

/** Rodzaj umowy o pracę z dat: bez końca = nieokreślony, okres próbny tylko gdy powiedziano. */
export function employmentKindOf(p: ContractParams): EmploymentKind {
  if (p.employment_kind === 'trial' && p.end) return 'trial'
  if (p.indefinite || !p.end) return 'indefinite'
  return 'fixed'
}

/** Nowe dane z odpowiedzi łączymy ze starymi (puste nie kasują wpisanych). */
export function mergeParams(base: ContractParams, add: ContractParams): ContractParams {
  const out: ContractParams = { ...base }
  for (const [k, v] of Object.entries(add) as [keyof ContractParams, unknown][]) {
    if (v === undefined || v === null || v === '') continue
    ;(out as Record<string, unknown>)[k] = v
  }
  if (add.end) out.indefinite = false
  if (add.indefinite) out.end = null
  return out
}

/** Zmiany aneksu nakładane na dane umowy (po podpisaniu aneksu). */
export function applyAnnex(contract: ContractParams, annex: ContractParams): ContractParams {
  const next = mergeParams(contract, {
    position: annex.position,
    salary: annex.salary,
    hourly_rate: annex.hourly_rate,
    work_time: annex.work_time,
    workplace: annex.workplace,
    end: annex.end,
    indefinite: annex.indefinite,
  })
  if (next.indefinite) next.employment_kind = 'indefinite'
  else if (annex.end && next.employment_kind === 'indefinite') next.employment_kind = 'fixed'
  return next
}

// ——— odczyt poleceń z tekstu (MiSKA, WhatsApp) ———

/** Małe litery bez znaków diakrytycznych, znak po znaku (indeksy zgodne z oryginałem). */
export function fold(s: string): string {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    let f = ch.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    if (f === 'ł') f = 'l'
    out += f.length === 1 ? f : f.length === 0 ? ch : f[0]
  }
  return out
}

const pad = (n: number) => String(n).padStart(2, '0')

function isoDate(d: number, m: number, y: number | null, today: string): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  let year = y ?? Number(today.slice(0, 4))
  if (year < 100) year += 2000
  let iso = `${year}-${pad(m)}-${pad(d)}`
  // bez roku: data z przeszłości (o więcej niż miesiąc) = przyszły rok
  if (y === null && days(today, iso) < -31) iso = `${year + 1}-${pad(m)}-${pad(d)}`
  const t = new Date(`${iso}T12:00:00Z`)
  if (t.getUTCDate() !== d) return null
  return iso
}

/** Daty z tekstu z oznaczeniem, czy to początek, czy koniec („od … do …”). */
export function parseDates(f: string, today: string): { start: string | null; end: string | null } {
  let start: string | null = null
  let end: string | null = null
  const re = /(?<![\d.,/])(\d{4})-(\d{2})-(\d{2})(?!\d)|(?<![\d.,/])(\d{1,2})([.\-/])(\d{1,2})(?:\5(\d{4}|\d{2}))?(?!\d|[.,]\d)/g
  for (const m of f.matchAll(re)) {
    let iso: string | null
    if (m[1]) iso = isoDate(Number(m[3]), Number(m[2]), Number(m[1]), today)
    else {
      // „1/2 etatu” to nie data; „30.5 zł” też nie
      if (m[5] === '/' && !m[7]) continue
      const after = f.slice((m.index ?? 0) + m[0].length)
      if (LEX.currency.test(after) || /^\s*(\/\s*h|etat)/.test(after)) continue
      iso = isoDate(Number(m[4]), Number(m[6]), m[7] ? Number(m[7]) : null, today)
    }
    if (!iso) continue
    const before = f.slice(Math.max(0, (m.index ?? 0) - 14), m.index)
    if (LEX.endWords.test(before)) end = end ?? iso
    else if (LEX.startWords.test(before)) start = start ?? iso
    else if (!start) start = iso
    else if (!end) end = iso
  }
  return { start, end }
}

const NUM = /(\d[\d  ]*(?:[.,]\d{1,2})?)/
const toNum = (s: string) => Number(s.replace(/[  ]/g, '').replace(',', '.'))

/** Liczba zaraz po słowie kluczowym (do 25 znaków dalej). */
function numberAfter(f: string, key: RegExp): number | null {
  const m = key.exec(f)
  if (!m) return null
  const rest = f.slice(m.index + m[0].length, m.index + m[0].length + 40)
  const n = new RegExp(`^[^\\d]{0,25}?${NUM.source}`).exec(rest)
  if (!n) return null
  const v = toNum(n[1])
  return Number.isFinite(v) && v > 0 ? v : null
}

/** Tekst po słowie kluczowym do przecinka / kropki / kolejnego pola (z oryginalną pisownią). */
function textAfter(orig: string, f: string, key: RegExp, stops: RegExp[]): string | null {
  const m = key.exec(f)
  if (!m) return null
  const from = m.index + m[0].length
  let to = f.length
  const cut = /[,;\n]|\.\s|\.$/.exec(f.slice(from))
  if (cut) to = Math.min(to, from + cut.index)
  for (const s of stops) {
    const g = new RegExp(s.source, s.flags.replace('g', '') + 'g')
    g.lastIndex = from
    const x = g.exec(f)
    if (x && x.index >= from && x.index < to) to = x.index
  }
  const dateStop = /\s(od|do|from|з|по|до)\s+\d/.exec(f.slice(from, to))
  if (dateStop) to = from + dateStop.index
  const v = orig
    .slice(from, to)
    .replace(/^[\s:=\-–—]+/, '')
    .replace(/^(na|to|jako|ako|як)\s+/i, '')
    .trim()
  return v ? v.slice(0, 150) : null
}

/** Wszystko, co da się odczytać z wiadomości o umowie albo aneksie. */
export function parseContractText(text: string, today: string): { kind: RegisterKind | null; annex: boolean; params: ContractParams } {
  const orig = text
  const f = fold(text)
  const p: ContractParams = {}
  const kind: RegisterKind | null = LEX.employment.test(f) ? 'employment_contract' : LEX.civil.test(f) ? 'civil_law' : null
  const { start, end } = parseDates(f, today)
  const annex = LEX.annex.test(f)
  if (annex) {
    if (start) p.effective = start
    if (end) p.end = end
  } else {
    if (start) p.start = start
    if (end) p.end = end
  }
  if (LEX.indefinite.test(f)) p.indefinite = true
  if (LEX.trial.test(f)) p.employment_kind = 'trial'
  const salary = numberAfter(f, LEX.salary)
  if (salary) p.salary = salary
  const rate = numberAfter(f, LEX.rate) ?? (LEX.rateSuffix.exec(f) ? toNum(LEX.rateSuffix.exec(f)![1]) : null)
  if (rate) p.hourly_rate = rate
  if (!p.hourly_rate && RT.minimumRateAllowed && LEX.minimumRate.test(f)) p.minimum_rate = true
  // kwota bez słowa: przy umowie o pracę to pensja, przy zleceniu (do 500) stawka
  if (!salary && !rate && !annex) {
    const m = new RegExp(`${NUM.source}\\s*(zl|pln|eur|€|kc|грн|uah|гривень)`).exec(f)
    if (m) {
      const v = toNum(m[1])
      if (kind === 'employment_contract' && v >= 500) p.salary = v
      else if (kind === 'civil_law' && v < 500) p.hourly_rate = v
    }
  }
  const stops = [LEX.salary, LEX.rate, LEX.workplace, LEX.position, LEX.workTimeWord, LEX.fullTime, LEX.halfTime, LEX.pesel, LEX.address, LEX.subject]
  const position = textAfter(orig, f, LEX.position, stops)
  if (position) p.position = position
  const workplace = textAfter(orig, f, LEX.workplace, stops)
  if (workplace) p.workplace = workplace
  if (!annex && kind !== 'employment_contract') {
    const subject = textAfter(orig, f, LEX.subject, stops)
    if (subject) p.subject = subject
  }
  if (LEX.fullTime.test(f)) p.work_time = workTimeText(1, 1)
  else if (LEX.halfTime.test(f)) p.work_time = workTimeText(1, 2)
  else {
    const fr = LEX.fraction.exec(f)
    if (fr && (fr[3] || LEX.workTimeWord.test(f))) {
      const a = Number(fr[1])
      const b = Number(fr[2])
      if (a > 0 && b > 0 && a <= b) p.work_time = workTimeText(a, b)
    }
  }
  const pesel = /\b(\d{10,11})\b/.exec(f.slice((LEX.pesel.exec(f)?.index ?? f.length)))
  if (pesel) p.pesel = pesel[1]
  const address = textAfter(orig, f, LEX.address, [LEX.pesel, LEX.salary, LEX.rate, LEX.position, LEX.workplace])
  if (address) {
    // adres ma przecinki – bierzemy do końca zdania
    const m = LEX.address.exec(f)!
    const rest = orig.slice(m.index + m[0].length).replace(/^[\s:=\-–—]+/, '')
    const stop = rest.search(/\s(pesel|stanowisk|wynagrodz|stawk|od \d|рнокпп|посад|оклад|зарплат|ставк|з \d|\n)/i)
    p.address = (stop > 0 ? rest.slice(0, stop) : rest).trim().replace(/[.;]$/, '').slice(0, 200)
  }
  return { kind, annex, params: p }
}

/** Polecenie przygotowania umowy / aneksu (a nie pytanie o umowy). */
export const isContractCommand = (normalized: string) => LEX.intent.test(fold(normalized))
/** Wiadomość wygląda na odpowiedź z brakującymi danymi. */
export const looksLikeAnswer = (normalized: string) => LEX.answerHint.test(fold(normalized))
/** Podpis pliku mówi, że to (podpisana) umowa. */
export const isScanCaption = (normalized: string) => LEX.scan.test(fold(normalized))
export const saysSigned = (normalized: string) => LEX.signedWord.test(fold(normalized))

// ——— osoba z kartoteki w tekście ———

export interface WorkerLite {
  id: string
  first_name: string
  last_name: string
  pesel?: string | null
  address?: string | null
  active?: boolean
}

const words = (s: string | null | undefined) =>
  fold(s ?? '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w.length > 1)

/** Słowo z tekstu pasuje do części nazwiska także w odmianie (Kowalskiego, Kowalskiemu, Новаку). */
const fits = (name: string, ws: string[]) => {
  if (name.length < 3) return ws.includes(name)
  const stem = name.slice(0, Math.max(3, name.length - (name.length > 5 ? 2 : 1)))
  return ws.some(w => w === name || (w.startsWith(stem) && w.length <= name.length + 4))
}

/**
 * Kogo dotyczy wiadomość: najpierw PESEL, potem imię i nazwisko, na końcu samo nazwisko (gdy jedno w firmie).
 * Zwraca osobę tylko, gdy jest jedna pasująca.
 */
export function findWorker<W extends WorkerLite>(text: string, workers: W[]): W | null {
  const digits = text.replace(/[^\d]/g, ' ')
  for (const w of workers) if (w.pesel && w.pesel.length >= 10 && digits.split(' ').includes(w.pesel)) return w
  const ws = words(text)
  const lastFits = (w: W) => words(w.last_name).length > 0 && words(w.last_name).every(n => fits(n, ws))
  const firstFits = (w: W) => words(w.first_name).length > 0 && words(w.first_name).every(n => fits(n, ws))
  const full = workers.filter(w => lastFits(w) && firstFits(w))
  if (full.length === 1) return full[0]
  if (full.length > 1) {
    const active = full.filter(w => w.active !== false)
    return active.length === 1 ? active[0] : null
  }
  const last = workers.filter(lastFits)
  if (last.length === 1) return last[0]
  return null
}

/** Następny numer aneksu do umowy. */
export const nextAnnexIndex = (existing: (string | null | undefined)[]) => {
  let max = 0
  for (const n of existing) {
    const m = /\/A(\d+)$/.exec(n ?? '')
    if (m) max = Math.max(max, Number(m[1]))
  }
  return max + 1
}

/** Liczba z separatorami do wiadomości i aneksu. */
export const money = (v: number) =>
  `${v.toLocaleString(RT.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ /g, ' ')} ${RT.currency}`

/** 2026-12-01 → 01.12.2026 */
export const dmy = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('.') : '')
