/**
 * Statystyki ekranu „FAQ / AI Analytics” (/nimda/ai-analytics) liczone z prawdziwych rozmów z MiSKą
 * (tabela ai_assistant_answers z migracji 036: kto, w jakiej firmie, o co pytał, co dostał, ocena i komentarz).
 * Czyste funkcje – bez bazy, żeby dało się je testować.
 */

export interface MiskaRow {
  id: string
  company_id: string | null
  user_id: string | null
  role: string | null
  question: string
  answer: string | null
  flagged: boolean
  flag_reason: 'no_data' | 'unknown' | 'error' | null
  flag_detail?: string | null
  rating: 1 | -1 | null
  comment: string | null
  reviewed_at: string | null
  created_at: string
  companies?: { name: string | null } | null
  users?: { name: string | null; email: string | null } | null
}

/** Wynik dopasowania intencji dla jednego pytania (z lib/intent-matcher). */
export interface IntentHit {
  intentKey: string
  confidence: number
}

export type MiskaRange = 'today' | '7days' | '30days' | '90days' | 'all'

export function rangeStart(range: string | null | undefined, now = new Date()): Date {
  switch (range) {
    case 'today': {
      const d = new Date(now)
      d.setHours(0, 0, 0, 0)
      return d
    }
    case '7days':
      return new Date(now.getTime() - 7 * 86_400_000)
    case '90days':
      return new Date(now.getTime() - 90 * 86_400_000)
    case 'all':
      return new Date('2020-01-01T00:00:00Z')
    default:
      return new Date(now.getTime() - 30 * 86_400_000)
  }
}

/** Odpowiedź do poprawy: użytkownik dał łapkę w dół / komentarz albo MiSKa sama oznaczyła problem – i nikt jeszcze nie sprawdził. */
export function needsReview(r: Pick<MiskaRow, 'flagged' | 'rating' | 'comment' | 'reviewed_at'>): boolean {
  return (r.flagged || r.rating === -1 || !!r.comment) && !r.reviewed_at
}

/** Odpowiedź „bez zastrzeżeń”: jest treść, brak automatycznej flagi i brak łapki w dół. */
function isOk(r: MiskaRow): boolean {
  return !!r.answer && !r.flagged && r.rating !== -1
}

const round1 = (n: number) => Math.round(n * 10) / 10

export interface MiskaDashboardStats {
  totalMessages: number
  aiResponses: number
  accountantResponses: number
  autoSentResponses: number
  pendingApproval: number
  editedByAccountant: number
  avgConfidence: number
  aiSuccessRate: number
  topIntent: string
  unknownIntentCount: number
  // MiSKa
  source: 'miska'
  ratedCount: number
  goodCount: number
  wrongCount: number
  commentedCount: number
  flaggedCount: number
  errorCount: number
  referredCount: number
  openIssues: number
  uniqueUsers: number
  uniqueCompanies: number
}

export function miskaDashboardStats(rows: MiskaRow[], intents: Map<string, IntentHit>): MiskaDashboardStats {
  const total = rows.length
  const answered = rows.filter(r => !!r.answer).length
  const intentCounts: Record<string, number> = {}
  const confs: number[] = []
  for (const r of rows) {
    const hit = intents.get(r.id)
    if (!hit) continue
    intentCounts[hit.intentKey] = (intentCounts[hit.intentKey] || 0) + 1
    confs.push(hit.confidence)
  }
  const known = Object.entries(intentCounts)
    .filter(([k]) => k !== 'unknown_intent')
    .sort((a, b) => b[1] - a[1])
  const okCount = rows.filter(isOk).length
  return {
    totalMessages: total,
    aiResponses: answered,
    // MiSKa odpowiada sama – „księgowa” = pytania, które MiSKa odesłała do księgowej (nie wiedziała)
    accountantResponses: rows.filter(r => r.flag_reason === 'unknown').length,
    autoSentResponses: answered,
    pendingApproval: rows.filter(needsReview).length,
    editedByAccountant: rows.filter(r => r.reviewed_at && (r.rating === -1 || !!r.comment || r.flagged)).length,
    avgConfidence: confs.length ? round1(confs.reduce((a, b) => a + b, 0) / confs.length) : 0,
    aiSuccessRate: total ? round1((okCount / total) * 100) : 0,
    topIntent: known[0]?.[0] ?? (total ? 'unknown_intent' : '—'),
    unknownIntentCount: intentCounts['unknown_intent'] || 0,
    source: 'miska',
    ratedCount: rows.filter(r => r.rating !== null).length,
    goodCount: rows.filter(r => r.rating === 1).length,
    wrongCount: rows.filter(r => r.rating === -1).length,
    commentedCount: rows.filter(r => !!r.comment).length,
    flaggedCount: rows.filter(r => r.flagged).length,
    errorCount: rows.filter(r => r.flag_reason === 'error').length,
    referredCount: rows.filter(r => r.flag_reason === 'unknown').length,
    openIssues: rows.filter(needsReview).length,
    uniqueUsers: new Set(rows.map(r => r.user_id).filter(Boolean)).size,
    uniqueCompanies: new Set(rows.map(r => r.company_id).filter(Boolean)).size,
  }
}

export interface MiskaFrequentQuestion {
  question: string
  count: number
  relatedIntent?: string
  avgConfidence: number
  autoSentCount: number
  accountantRequiredCount: number
  editedCount: number
  lastOccurrence: string
  wrongCount: number
  askers: string[]
}

export function personLabel(r: Pick<MiskaRow, 'users' | 'role'>): string {
  const base = r.users?.name?.trim() || r.users?.email || 'Nieznany użytkownik'
  return r.role === 'super_admin' ? `${base} (superadmin)` : base
}

export function miskaFrequentQuestions(
  rows: MiskaRow[],
  intents: Map<string, IntentHit>,
  limit: number,
): MiskaFrequentQuestion[] {
  const map = new Map<string, { display: string; rows: MiskaRow[] }>()
  for (const r of rows) {
    const key = r.question
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/[?!.\s]+$/, '')
      .trim()
    if (!key) continue
    const g = map.get(key) ?? { display: r.question.trim(), rows: [] }
    g.rows.push(r)
    map.set(key, g)
  }
  return [...map.values()]
    .map(({ display, rows: rs }) => {
      const hits = rs.map(r => intents.get(r.id)).filter((h): h is IntentHit => !!h)
      const intentCounts: Record<string, number> = {}
      hits.forEach(h => (intentCounts[h.intentKey] = (intentCounts[h.intentKey] || 0) + 1))
      return {
        question: display,
        count: rs.length,
        relatedIntent: Object.entries(intentCounts).sort((a, b) => b[1] - a[1])[0]?.[0],
        avgConfidence: hits.length ? round1(hits.reduce((a, h) => a + h.confidence, 0) / hits.length) : 0,
        autoSentCount: rs.filter(r => !!r.answer).length,
        accountantRequiredCount: rs.filter(r => r.flag_reason === 'unknown').length,
        editedCount: rs.filter(r => r.rating === -1 || !!r.comment).length,
        wrongCount: rs.filter(r => r.rating === -1).length,
        lastOccurrence: rs.reduce((m, r) => (r.created_at > m ? r.created_at : m), rs[0].created_at),
        askers: [...new Set(rs.map(personLabel))].slice(0, 5),
      }
    })
    .sort((a, b) => b.count - a.count || (b.lastOccurrence > a.lastOccurrence ? 1 : -1))
    .slice(0, limit)
}

const STOP_WORDS = new Set([
  'i',
  'że',
  'czy',
  'mam',
  'jest',
  'do',
  'na',
  'w',
  'się',
  'mi',
  'ale',
  'to',
  'nie',
  'co',
  'jak',
  'tak',
  'jeszcze',
  'już',
  'tylko',
  'bo',
  'z',
  'za',
  'od',
  'po',
  'przy',
  'bez',
  'dla',
  'przez',
  'o',
  'ile',
  'jaki',
  'jaka',
  'jakie',
  'mój',
  'moja',
  'moje',
  'moich',
  'mnie',
  'jestem',
  'są',
  'był',
  'była',
  'było',
  'być',
  'może',
  'można',
  'proszę',
  'gdzie',
  'kiedy',
  'które',
  'który',
  'która',
  'oraz',
  'lub',
  'albo',
  'też',
  'także',
  'ten',
  'tego',
  'tym',
  'tej',
  'ta',
  'te',
  'mamy',
])

export interface MiskaPhrase {
  phrase: string
  count: number
  company_count: number
  user_count: number
  related_intents: string[]
  trend: 'rising' | 'falling' | 'stable'
}

/** Najczęstsze słowa z pytań (bez słów pomocniczych) z liczbą firm i osób, które ich użyły. */
export function miskaPhraseStats(
  rows: MiskaRow[],
  intents: Map<string, IntentHit>,
  limit: number,
  now = new Date(),
): MiskaPhrase[] {
  const mid = now.getTime() - 7 * 86_400_000
  const map = new Map<
    string,
    { count: number; recent: number; companies: Set<string>; users: Set<string>; intents: Set<string> }
  >()
  for (const r of rows) {
    const words = new Set(
      r.question
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter(w => w.length > 2 && !STOP_WORDS.has(w) && !/^\d+$/.test(w)),
    )
    const hit = intents.get(r.id)
    const recent = new Date(r.created_at).getTime() >= mid
    for (const w of words) {
      const g = map.get(w) ?? { count: 0, recent: 0, companies: new Set(), users: new Set(), intents: new Set() }
      g.count++
      if (recent) g.recent++
      if (r.company_id) g.companies.add(r.company_id)
      if (r.user_id) g.users.add(r.user_id)
      if (hit && hit.intentKey !== 'unknown_intent') g.intents.add(hit.intentKey)
      map.set(w, g)
    }
  }
  return [...map.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0], 'pl'))
    .slice(0, limit)
    .map(([phrase, g]) => {
      const older = g.count - g.recent
      return {
        phrase,
        count: g.count,
        company_count: g.companies.size,
        user_count: g.users.size,
        related_intents: [...g.intents],
        trend: g.recent > older ? 'rising' : g.recent < older && older > 1 ? 'falling' : 'stable',
      }
    })
}

/** Liczba użyć i śr. pewność każdej intencji – nadpisuje statyczne liczniki z ai_intent_patterns. */
export function intentUsage(rows: MiskaRow[], intents: Map<string, IntentHit>) {
  const out: Record<
    string,
    { usage_count: number; avg_confidence: number; success_rate: number; wrong_classification_count: number }
  > = {}
  const acc: Record<string, { n: number; conf: number; ok: number; wrong: number }> = {}
  for (const r of rows) {
    const hit = intents.get(r.id)
    if (!hit) continue
    const a = (acc[hit.intentKey] ??= { n: 0, conf: 0, ok: 0, wrong: 0 })
    a.n++
    a.conf += hit.confidence
    if (isOk(r)) a.ok++
    if (r.rating === -1) a.wrong++
  }
  for (const [k, a] of Object.entries(acc)) {
    out[k] = {
      usage_count: a.n,
      avg_confidence: round1(a.conf / a.n),
      success_rate: round1((a.ok / a.n) * 100),
      wrong_classification_count: a.wrong,
    }
  }
  return out
}

export interface MiskaResponseToImprove {
  id: string
  date: string
  companyName?: string
  userName: string
  userEmail?: string | null
  isSuperAdmin: boolean
  customerMessage: string
  detectedIntent?: string
  confidence: number
  aiDraftAnswer?: string
  finalAnswer?: string
  status: string
  accountantFeedback?: string
  rating: 1 | -1 | null
  userComment: string | null
  flagReason: MiskaRow['flag_reason']
  flagDetail: string | null
  reviewedAt: string | null
}

export const FLAG_LABELS: Record<string, string> = {
  no_data: 'Nie pobrano danych',
  unknown: 'MiSKa nie wiedziała',
  error: 'Błąd MiSKi',
}

export function toResponseToImprove(r: MiskaRow, hit?: IntentHit): MiskaResponseToImprove {
  const feedback =
    r.rating === -1
      ? 'Oznaczona jako błędna'
      : r.comment
        ? 'Komentarz użytkownika'
        : r.flag_reason
          ? FLAG_LABELS[r.flag_reason]
          : undefined
  return {
    id: r.id,
    date: r.created_at,
    companyName: r.companies?.name ?? undefined,
    userName: personLabel(r),
    userEmail: r.users?.email ?? null,
    isSuperAdmin: r.role === 'super_admin',
    customerMessage: r.question,
    detectedIntent: hit?.intentKey,
    confidence: hit?.confidence ?? 0,
    aiDraftAnswer: r.answer ?? undefined,
    status: r.reviewed_at ? 'reviewed' : 'open',
    accountantFeedback: feedback,
    rating: r.rating,
    userComment: r.comment,
    flagReason: r.flag_reason,
    flagDetail: r.flag_detail ?? null,
    reviewedAt: r.reviewed_at,
  }
}
