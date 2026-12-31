/**
 * Skuteczność odpowiedzi MiSKi (zadanie 22): statusy weryfikacji, kategorie pytań, walidacja oceny księgowej,
 * statystyki dla panelu superadmina i wykrywanie danych osobowych przed publikacją w bazie wiedzy.
 * Czyste funkcje – bez bazy, do testów. Identyczne w PL/SK/UA; teksty kraju w answer-quality-texts.ts.
 *
 * Zasady: niezweryfikowana odpowiedź NIE jest poprawna (procent poprawnych tylko ze sprawdzonych);
 * korekta trafia do bazy wiedzy (miska_knowledge) dopiero po zatwierdzeniu i anonimizacji – to nie jest trenowanie modelu.
 */
import { AQ_ERRORS, CATEGORY_KEYWORDS } from './answer-quality-texts'

export const VERIFICATION_STATUSES = ['pending', 'correct', 'partial', 'incorrect', 'forwarded'] as const
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number]

/** Oceny, które wystawia księgowa / superadmin. */
export const REVIEW_STATUSES = ['correct', 'partial', 'incorrect'] as const
export type ReviewStatus = (typeof REVIEW_STATUSES)[number]

export const ERROR_REASONS = [
  'no_data',
  'outdated_data',
  'wrong_law',
  'wrong_calculation',
  'wrong_company_or_period',
  'misunderstood',
  'incomplete',
  'wrong_app_instruction',
  'other',
] as const
export type ErrorReason = (typeof ERROR_REASONS)[number]

export const ANSWER_CATEGORIES = [
  'taxes',
  'invoices',
  'costs',
  'documents',
  'bank',
  'hr',
  'app',
  'command',
  'other',
] as const
export type AnswerCategory = (typeof ANSWER_CATEGORIES)[number]

/** code = odpowiedź z danych aplikacji bez AI (polecenia, podatki z rozliczeń), model = model językowy. */
export type AnswerSource = 'code' | 'model'

export const isStatus = (v: unknown): v is VerificationStatus =>
  typeof v === 'string' && (VERIFICATION_STATUSES as readonly string[]).includes(v)
export const isCategory = (v: unknown): v is AnswerCategory =>
  typeof v === 'string' && (ANSWER_CATEGORIES as readonly string[]).includes(v)
export const isReason = (v: unknown): v is ErrorReason =>
  typeof v === 'string' && (ERROR_REASONS as readonly string[]).includes(v)

/** Małe litery bez znaków diakrytycznych (ą→a, č→c, й→и), pojedyncze spacje. */
export function normalizeForMatch(s: string): string {
  return ` ${String(s ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `
}

/** Słowo kluczowe na początku wyrazu; spacja na końcu słowa = cały wyraz („jak ”). */
function keywordIn(normalizedQuestion: string, word: string): boolean {
  const kw = normalizeForMatch(word).trim()
  if (!kw) return false
  return normalizedQuestion.includes(word.endsWith(' ') ? ` ${kw} ` : ` ${kw}`)
}

const CATEGORY_ORDER: AnswerCategory[] = ['taxes', 'invoices', 'costs', 'hr', 'bank', 'documents', 'app']

/**
 * Kategoria pytania: najpierw ścieżka odpowiedzi (polecenie, podatki, narzędzia modelu, temat z WhatsAppa),
 * potem słowa kluczowe kraju. Brak dopasowania = „Inne”.
 */
export function detectCategory(input: {
  question: string
  intent?: string | null
  tools?: string[] | null
  topic?: string | null
  taxIntent?: boolean
}): AnswerCategory {
  const intent = (input.intent ?? '').toLowerCase()
  if (intent.startsWith('polecenie')) return 'command'
  if (input.taxIntent) return 'taxes'
  const tools = input.tools ?? []
  if (tools.includes('utworz_szkic_faktury')) return 'invoices'
  if (tools.includes('suma_zakupow') || tools.includes('pozycje_faktur')) return 'costs'
  if (input.topic === 'program') return 'app'
  const q = normalizeForMatch(input.question)
  for (const cat of CATEGORY_ORDER) {
    const words = CATEGORY_KEYWORDS[cat] ?? []
    if (words.some(w => keywordIn(q, w))) return cat
  }
  return 'other'
}

/** Pola rejestru zapisywane razem z odpowiedzią (ai_assistant_answers). */
export function qualityFields(input: {
  question: string
  source: AnswerSource
  forwarded: boolean
  intent?: string | null
  tools?: string[] | null
  topic?: string | null
  taxIntent?: boolean
}): { answer_source: AnswerSource; category: AnswerCategory; verification_status: VerificationStatus } {
  return {
    answer_source: input.source,
    category: detectCategory(input),
    verification_status: input.forwarded ? 'forwarded' : 'pending',
  }
}

const MAX = 4000
const txt = (v: unknown) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim() : '')

export interface ReviewInput {
  status: ReviewStatus
  corrected_answer: string | null
  error_reason: ErrorReason | null
  error_note: string | null
  propose_knowledge: boolean
  send_to_client: boolean
}

/**
 * Walidacja oceny księgowej: „Poprawna” bez przyczyny; „Częściowo poprawna” i „Niepoprawna” z przyczyną,
 * „Niepoprawna” z poprawioną odpowiedzią. Do wiedzy: poprawna odpowiedź MiSKi albo poprawka.
 */
export function cleanReview(body: unknown): ReviewInput | { error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const status = b.status
  if (status !== 'correct' && status !== 'partial' && status !== 'incorrect') return { error: AQ_ERRORS.status }
  const corrected = txt(b.corrected_answer)
  const note = txt(b.error_note)
  if (corrected.length > MAX || note.length > MAX) return { error: AQ_ERRORS.tooLong }
  const reason = status === 'correct' ? null : isReason(b.error_reason) ? b.error_reason : null
  if (status !== 'correct' && !reason) return { error: AQ_ERRORS.reason }
  if (status === 'incorrect' && corrected.length < 2) return { error: AQ_ERRORS.corrected }
  const correctedAnswer = status === 'correct' ? null : corrected.length >= 2 ? corrected : null
  const propose = b.propose_knowledge === true
  if (propose && status !== 'correct' && !correctedAnswer) return { error: AQ_ERRORS.proposeNeedsAnswer }
  const send = b.send_to_client === true
  if (send && !correctedAnswer) return { error: AQ_ERRORS.sendNeedsCorrection }
  return {
    status,
    corrected_answer: correctedAnswer,
    error_reason: reason,
    error_note: note || null,
    propose_knowledge: propose,
    send_to_client: send,
  }
}

/** Czy odpowiedź można ocenić (jest treść i sprawa nie czeka u księgowej jako przekazana). */
export function reviewBlocker(row: { answer: string | null; verification_status: string | null }): string | null {
  if (!row.answer) return AQ_ERRORS.noAnswer
  if (row.verification_status === 'forwarded') return AQ_ERRORS.forwarded
  return null
}

// ─── Statystyki ────────────────────────────────────────────────────────────

export interface QualityRow {
  created_at: string
  company_id: string | null
  category: string | null
  answer_source: string | null
  verification_status: string | null
  error_reason: string | null
  answer: string | null
}

export interface Bucket {
  total: number
  verified: number
  correct: number
  partial: number
  incorrect: number
  forwarded: number
  pending: number
  /** null = brak sprawdzonych odpowiedzi (nie 0 % i nie 100 %) */
  pctCorrect: number | null
  pctNeedsCorrection: number | null
  pctForwarded: number | null
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null)

function emptyCounts() {
  return { total: 0, verified: 0, correct: 0, partial: 0, incorrect: 0, forwarded: 0, pending: 0 }
}

function finish(c: ReturnType<typeof emptyCounts>): Bucket {
  return {
    ...c,
    pctCorrect: pct(c.correct, c.verified),
    pctNeedsCorrection: pct(c.partial + c.incorrect, c.verified),
    pctForwarded: pct(c.forwarded, c.total),
  }
}

/** Liczona jest odpowiedź z treścią albo sprawa przekazana księgowej; błędy techniczne (brak odpowiedzi) osobno. */
export const countsAsAiAnswer = (r: Pick<QualityRow, 'answer' | 'verification_status'>) =>
  !!r.answer || r.verification_status === 'forwarded'

function add(c: ReturnType<typeof emptyCounts>, r: QualityRow) {
  c.total++
  const s = isStatus(r.verification_status) ? r.verification_status : 'pending'
  c[s]++
  if (s === 'correct' || s === 'partial' || s === 'incorrect') c.verified++
}

export type TimeBucket = 'day' | 'week' | 'month'

export function bucketFor(days: number): TimeBucket {
  if (days <= 14) return 'day'
  if (days <= 120) return 'week'
  return 'month'
}

/** Klucz okresu: dzień RRRR-MM-DD, tydzień = poniedziałek RRRR-MM-DD, miesiąc RRRR-MM (UTC). */
export function periodKey(iso: string, bucket: TimeBucket): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  if (bucket === 'month') return d.toISOString().slice(0, 7)
  if (bucket === 'week') {
    const day = (d.getUTCDay() + 6) % 7
    d.setUTCDate(d.getUTCDate() - day)
  }
  return d.toISOString().slice(0, 10)
}

export interface QualityStats extends Bucket {
  failed: number
  topErrors: { reason: string; count: number }[]
  byCategory: ({ category: string } & Bucket)[]
  bySource: ({ source: string } & Bucket)[]
  timeline: ({ period: string } & Bucket)[]
  bucket: TimeBucket
}

export function qualityStats(rows: QualityRow[], bucket: TimeBucket): QualityStats {
  const all = emptyCounts()
  const cats = new Map<string, ReturnType<typeof emptyCounts>>()
  const srcs = new Map<string, ReturnType<typeof emptyCounts>>()
  const times = new Map<string, ReturnType<typeof emptyCounts>>()
  const errors = new Map<string, number>()
  let failed = 0
  const get = (m: Map<string, ReturnType<typeof emptyCounts>>, k: string) => {
    let v = m.get(k)
    if (!v) m.set(k, (v = emptyCounts()))
    return v
  }
  for (const r of rows) {
    if (!countsAsAiAnswer(r)) {
      failed++
      continue
    }
    add(all, r)
    add(get(cats, isCategory(r.category) ? r.category : 'other'), r)
    add(get(srcs, r.answer_source === 'code' || r.answer_source === 'model' ? r.answer_source : 'model'), r)
    add(get(times, periodKey(r.created_at, bucket)), r)
    if ((r.verification_status === 'partial' || r.verification_status === 'incorrect') && r.error_reason) {
      errors.set(r.error_reason, (errors.get(r.error_reason) ?? 0) + 1)
    }
  }
  return {
    ...finish(all),
    failed,
    topErrors: [...errors].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    byCategory: ANSWER_CATEGORIES.filter(c => cats.has(c)).map(c => ({ category: c, ...finish(cats.get(c)!) })),
    bySource: [...srcs].map(([source, c]) => ({ source, ...finish(c) })),
    timeline: [...times].sort((a, b) => a[0].localeCompare(b[0])).map(([period, c]) => ({ period, ...finish(c) })),
    bucket,
  }
}

// ─── Anonimizacja przed publikacją w bazie wiedzy ─────────────────────────

/**
 * Dane, które mogą wskazać firmę albo osobę: e-mail, telefon, rachunek, długie numery (NIP, PESEL, IČO, ЄДРПОУ…),
 * numery dokumentów i podane nazwy (firmy, klienta). Zwraca rodzaje znalezionych danych.
 */
const LEGAL_FORMS = new Set(
  [
    'sp',
    'spolka',
    'firma',
    'jdg',
    'sa',
    'sro',
    's',
    'r',
    'o',
    'as',
    'zo',
    'tov',
    'fop',
    'тов',
    'фоп',
    'пп',
    'ат',
    'прат',
    'тзов',
    'фирма',
    'фірма',
  ].map(w => normalizeForMatch(w).trim()),
)

export function personalDataHits(text: string, names: (string | null | undefined)[] = []): string[] {
  const t = String(text ?? '')
  const hits = new Set<string>()
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) hits.add('email')
  if (/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}\b/.test(t.toUpperCase())) hits.add('iban')
  if (/(?:\+\d{2,3}[ -]?)?\b\d{3}[ -]\d{3}[ -]\d{3,4}\b/.test(t)) hits.add('phone')
  if (/\b\d{8,}\b/.test(t.replace(/(?<=\d)[ -](?=\d)/g, ''))) hits.add('id_number')
  if (/\b[\p{L}]{1,5}[/-]\d{1,6}[/-]\d{2,4}\b/u.test(t)) hits.add('doc_number')
  const norm = normalizeForMatch(t)
  for (const n of names) {
    const nn = normalizeForMatch(n ?? '').trim()
    // cała nazwa albo jej pierwszy człon bez formy prawnej („Czystolux” z „Czystolux Sp. z o.o.”, „Коваленко” z „ТОВ Коваленко”)
    const words = nn.split(' ').filter(Boolean)
    const first = words.find(w => !LEGAL_FORMS.has(w)) ?? ''
    // cała nazwa bez formy prawnej („Alfa Bud” z „Alfa Bud sp. z o.o.”)
    const core = words.filter(w => w.length > 1 && !LEGAL_FORMS.has(w)).join(' ')
    if (
      (nn.length >= 4 && norm.includes(` ${nn}`)) ||
      (first.length >= 5 && norm.includes(` ${first} `)) ||
      (core.length >= 4 && core.includes(' ') && norm.includes(` ${core} `))
    ) {
      hits.add('name')
      break
    }
  }
  return [...hits]
}

/** Kwota z walutą („48 000 zł”, „1.200,50 EUR”, „€300”) – w pytaniu wskazuje konkretną sprawę firmy. */
const AMOUNT_RE = /(?:\d[\d  .,]*\s?(?:zł|zl|pln|eur|euro|usd|gbp|czk|kč|uah|грн|€|\$|£)(?![\p{L}]))|(?:[€$£]\s?\d)/iu

/**
 * Czy wpis ze sprawy jednej firmy może trafić do wiedzy wszystkich firm: dane osobowe i nazwy w pytaniu lub
 * odpowiedzi (także nazwy kontrahentów firmy) oraz kwota w samym pytaniu (np. „zapłacić 48 000 zł firmie X”).
 * Kwota w odpowiedzi (np. limit z ustawy) nie blokuje.
 */
export function caseSpecificHits(
  question: string,
  answer: string,
  names: (string | null | undefined)[] = [],
): string[] {
  const hits = personalDataHits(`${question}\n${answer}`, names)
  if (AMOUNT_RE.test(String(question ?? ''))) hits.push('amount')
  return hits
}
