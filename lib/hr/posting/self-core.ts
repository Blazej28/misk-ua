/**
 * Delegowanie – etap 2 (czyste funkcje, bez bazy i bez tekstów; plik identyczny w PL, SK i UA):
 *  - pliki przy delegowaniu (skan A1, potwierdzenie zgłoszenia w kraju docelowym),
 *  - propozycja danych odczytanych przez AI ze skanu (osoba z Kadr zatwierdza),
 *  - widok pracownika („gdzie moje A1, do kiedy?”) i dopasowanie osoby po imieniu i nazwisku.
 */
import { daysBetween, postingPhase, type PostingPhase, type PostingRow } from './core'

export const POSTING_FILE_KINDS = ['a1', 'declaration', 'other'] as const
export type PostingFileKind = (typeof POSTING_FILE_KINDS)[number]

export interface PostingFile {
  path: string
  url: string
  name: string
  mime: string
  size: number
  kind: PostingFileKind
  uploaded_at: string
  uploaded_by: string | null
}

export const MAX_POSTING_FILES = 20
export const POSTING_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

export const isPostingFileKind = (k: unknown): k is PostingFileKind =>
  typeof k === 'string' && (POSTING_FILE_KINDS as readonly string[]).includes(k)

/** Lista plików z kolumny jsonb (odporna na stare / uszkodzone wpisy). */
export function postingFiles(raw: unknown): PostingFile[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (f): f is Record<string, unknown> => !!f && typeof f === 'object' && typeof (f as PostingFile).path === 'string',
    )
    .map(f => ({
      path: String(f.path),
      url: String(f.url ?? ''),
      name: String(f.name ?? 'plik'),
      mime: String(f.mime ?? 'application/octet-stream'),
      size: Number(f.size ?? 0) || 0,
      kind: isPostingFileKind(f.kind) ? f.kind : 'other',
      uploaded_at: String(f.uploaded_at ?? ''),
      uploaded_by: typeof f.uploaded_by === 'string' ? f.uploaded_by : null,
    }))
}

/** Bezpieczna nazwa pliku w magazynie (bez polskich znaków i spacji). */
export function safeFileName(name: string, mime: string): string {
  const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
  const base =
    name
      .replace(/\.[A-Za-z0-9]{1,5}$/, '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ł/g, 'l')
      .replace(/Ł/g, 'L')
      .replace(/[^\w-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'plik'
  return `${base}.${ext}`
}

// Odczyt skanu przez AI

export interface PostingProposal {
  doc: 'a1' | 'declaration' | 'other'
  number: string | null
  valid_from: string | null
  valid_until: string | null
  person: string | null
  country: string | null
  confidence: number
  file_path: string | null
  read_at: string
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const str = (v: unknown, max = 120) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const date = (v: unknown) => (typeof v === 'string' && DATE.test(v.slice(0, 10)) ? v.slice(0, 10) : null)

/** Oczyszczenie odpowiedzi modelu (JSON) – nigdy nie rzuca. */
export function sanitizeProposal(raw: unknown, filePath: string | null, now: string): PostingProposal | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const doc = r.doc === 'a1' || r.doc === 'declaration' ? r.doc : 'other'
  const country = str(r.country, 2)?.toUpperCase() ?? null
  let from = date(r.valid_from)
  let until = date(r.valid_until)
  if (from && until && until < from) [from, until] = [until, from]
  const p: PostingProposal = {
    doc,
    number: str(r.number, 60),
    valid_from: from,
    valid_until: until,
    person: str(r.person, 120),
    country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    confidence: Math.max(0, Math.min(1, Number(r.confidence ?? 0) || 0)),
    file_path: filePath,
    read_at: now,
  }
  return p.number || p.valid_from || p.valid_until ? p : null
}

/** Zmiany w delegowaniu po kliknięciu „Wpisz dane” przy propozycji z odczytu. */
export function proposalPatch(p: PostingProposal, today: string): Record<string, string | null> {
  if (p.doc === 'declaration')
    return {
      ...(p.number ? { declaration_ref: p.number } : {}),
      declaration_status: 'submitted',
      declaration_submitted_at: p.valid_from ?? today,
    }
  return {
    ...(p.number ? { a1_number: p.number } : {}),
    ...(p.valid_from ? { a1_valid_from: p.valid_from } : {}),
    ...(p.valid_until ? { a1_valid_until: p.valid_until } : {}),
    a1_status: 'issued',
  }
}

/** Czy osoba z odczytu pasuje do delegowania (inaczej ekran ostrzega). */
export function samePerson(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return true
  const n = (s: string) =>
    normalizeName(s)
      .split(' ')
      .filter(w => w.length > 1)
  const x = n(a)
  const y = n(b)
  return x.filter(w => y.includes(w)).length >= Math.min(2, x.length, y.length)
}

// Widok pracownika i dopasowanie osoby

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^\p{L}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Wybór osoby po imieniu i nazwisku z tekstu (np. „deleguj Jana Kowalskiego”). Odmiana: porównujemy początki słów
 * (Kowalskiego → kowalsk). Zwraca dokładnie jedną osobę albo listę pasujących.
 */
export function matchPeople<T extends { id: string; name: string }>(query: string, people: T[]): T[] {
  const q = normalizeName(query)
    .split(' ')
    .filter(w => w.length > 1)
  if (!q.length) return []
  // wspólny początek co najmniej 3 liter i najwyżej 2–3 litery różnicy (końcówki odmiany: Jana, Kowalskiego, Marka)
  const prefix = (a: string, b: string) => {
    let i = 0
    while (i < a.length && i < b.length && a[i] === b[i]) i++
    return i
  }
  const same = (a: string, b: string) => {
    if (a === b) return true
    const n = prefix(a, b)
    return n >= 3 && n >= Math.min(a.length, b.length) - 2
  }
  const scored = people
    .map(p => {
      const words = normalizeName(p.name).split(' ')
      const hits = q.filter(qw => words.some(w => same(w, qw))).length
      return { p, hits }
    })
    .filter(s => s.hits > 0)
  if (!scored.length) return []
  const best = Math.max(...scored.map(s => s.hits))
  const top = scored.filter(s => s.hits === best).map(s => s.p)
  // samo imię pasujące do kilku osób → lista; pełne dopasowanie (imię + nazwisko) → jedna osoba
  return top
}

export type A1State = 'issued' | 'expired' | 'short' | 'applied' | 'missing' | 'refused' | 'not_needed'

export interface WorkerPostingView {
  phase: PostingPhase
  daysToStart: number
  daysToEnd: number
  a1: A1State
  declaration: 'submitted' | 'missing' | 'not_needed'
}

/** Co pracownik ma wiedzieć o swoim wyjeździe (bez danych innych osób). */
export function workerView(
  p: PostingRow & { a1_number?: string | null },
  today: string,
  declarationRequired: boolean,
  a1Applies: boolean,
): WorkerPostingView {
  let a1: A1State
  if (!a1Applies || p.a1_status === 'not_needed') a1 = 'not_needed'
  else if (p.a1_status === 'issued') {
    if (p.a1_valid_until && p.a1_valid_until < today) a1 = 'expired'
    else if (p.a1_valid_until && p.a1_valid_until < p.end_date) a1 = 'short'
    else a1 = 'issued'
  } else if (p.a1_status === 'applied') a1 = 'applied'
  else if (p.a1_status === 'refused') a1 = 'refused'
  else a1 = 'missing'
  const declaration =
    p.declaration_status === 'submitted'
      ? 'submitted'
      : p.declaration_status === 'not_needed' || !declarationRequired
        ? 'not_needed'
        : 'missing'
  return {
    phase: postingPhase(p, today),
    daysToStart: daysBetween(today, p.start_date),
    daysToEnd: daysBetween(today, p.end_date),
    a1,
    declaration,
  }
}

/** Delegowania pokazywane pracownikowi: trwające i zaplanowane, a gdy ich brak – ostatnie zakończone (do 30 dni). */
export function relevantPostings<T extends Pick<PostingRow, 'start_date' | 'end_date'>>(list: T[], today: string): T[] {
  const open = list.filter(p => p.end_date >= today).sort((a, b) => a.start_date.localeCompare(b.start_date))
  if (open.length) return open.slice(0, 3)
  return list
    .filter(p => daysBetween(p.end_date, today) <= 30)
    .sort((a, b) => b.end_date.localeCompare(a.end_date))
    .slice(0, 1)
}

/** Ostatnie cyfry numeru telefonu (do porównania zapisów „600 123 456” i „+48600123456”). */
export const phoneTail = (s: string | null | undefined) =>
  String(s ?? '')
    .replace(/\D/g, '')
    .slice(-9)

/** Kod kraju z tekstu: „DE”, „Niemcy”, „do Niemiec”, „Austrii” (porównanie początków nazw). */
export function countryCode(input: string | null | undefined, names: Record<string, string>): string | null {
  const raw = String(input ?? '').trim()
  if (/^[A-Za-z]{2}$/.test(raw) && names[raw.toUpperCase()]) return raw.toUpperCase()
  const q = normalizeName(raw)
  if (q.length < 3) return null
  const exact = Object.entries(names).find(([, n]) => normalizeName(n) === q)
  if (exact) return exact[0]
  const k = Math.min(4, q.length)
  const hits = Object.entries(names).filter(([, n]) => normalizeName(n).slice(0, k) === q.slice(0, k))
  return hits.length === 1 ? hits[0][0] : null
}
