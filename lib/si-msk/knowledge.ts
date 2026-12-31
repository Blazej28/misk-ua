import type { SupabaseClient } from '@supabase/supabase-js'
import { APP_TIME_ZONE } from '@/lib/country'

/**
 * Ile wpisów wiedzy i znaków trafia do promptu MiSKi. Od MISK Brain 360 (pkt 8): najpierw wpisy pasujące do pytania,
 * nie po prostu najnowsze – przy setkach wpisów starsze, ale trafne odpowiedzi nie wypadają z promptu.
 * `fetch` – ile obowiązujących wpisów czytamy z bazy do wyboru.
 */
export const KNOWLEDGE_LIMITS = { entries: 30, chars: 16_000, fetch: 400 }

export interface KnowledgeEntry {
  question: string
  answer: string
  company_id: string | null
  /** RRRR-MM-DD; puste = bez ograniczenia (migracja 425) */
  valid_from?: string | null
  valid_to?: string | null
  source?: string | null
  status?: string | null
}

const clean = (s: string, max: number) =>
  String(s ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, max)

/** Początki słów (5 liter, bez polskich znaków) – wspólne dla rankingu wiedzy i kolejki „MiSKa nie wiedziała”. */
export const knowledgeWords = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ł/g, 'l')
      .split(/[^a-z0-9]+/)
      .filter(w => w.length >= 3)
      .map(w => w.slice(0, 5)),
  )

/** Wpis obowiązuje w danym dniu (RRRR-MM-DD) i jest opublikowany. */
export function knowledgeInForce(e: KnowledgeEntry, day: string): boolean {
  if (e.status && e.status !== 'published') return false
  if (e.valid_from && e.valid_from > day) return false
  if (e.valid_to && e.valid_to < day) return false
  return true
}

/**
 * Kolejność wpisów: najpierw pasujące do pytania (wspólne początki słów w pytaniu wpisu, mniej w odpowiedzi),
 * przy remisie wpisy tej firmy przed ogólnymi, potem kolejność z bazy (najnowsze).
 */
export function rankKnowledge(entries: KnowledgeEntry[], question = ''): KnowledgeEntry[] {
  const q = knowledgeWords(question)
  return entries
    .map((e, i) => {
      let s = 0
      if (q.size) {
        const qw = knowledgeWords(e.question)
        const aw = knowledgeWords(e.answer)
        for (const w of q) s += qw.has(w) ? 2 : aw.has(w) ? 1 : 0
      }
      return { e, s, own: e.company_id ? 0 : 1, i }
    })
    .sort((a, b) => b.s - a.s || a.own - b.own || a.i - b.i)
    .map(x => x.e)
}

/** Blok wiedzy do promptu: „P: … / O: …” (+ źródło i termin ważności), w limicie wpisów i znaków. */
export function knowledgeBlock(entries: KnowledgeEntry[], question = ''): string {
  const parts: string[] = []
  let used = 0
  for (const e of rankKnowledge(entries, question).slice(0, KNOWLEDGE_LIMITS.entries)) {
    const extra = [
      e.source ? `Źródło: ${clean(e.source, 500)}` : '',
      e.valid_to ? `Ważne do: ${e.valid_to}` : '',
    ].filter(Boolean)
    const part = `P: ${clean(e.question, 1000)}\nO: ${clean(e.answer, 4000)}${extra.length ? `\n${extra.join(' · ')}` : ''}`
    if (used + part.length > KNOWLEDGE_LIMITS.chars) continue
    parts.push(part)
    used += part.length + 2
  }
  return parts.join('\n\n')
}

function warsawToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: APP_TIME_ZONE }).format(new Date())
}

/** Opublikowane, obowiązujące dziś wpisy ogólne + tej firmy (najnowsze najpierw). Bez migracji 425 – bez dat i źródła. */
async function entriesInForce(supabase: SupabaseClient, companyId: string): Promise<KnowledgeEntry[]> {
  const query = (cols: string) =>
    supabase
      .from('miska_knowledge')
      .select(cols)
      .eq('active', true)
      .or(`company_id.is.null,company_id.eq.${companyId.replace(/[^\w-]/g, '')}`)
      .order('created_at', { ascending: false })
      .limit(KNOWLEDGE_LIMITS.fetch)
  let { data, error } = await query('question, answer, company_id, status, valid_from, valid_to, source')
  if (error?.code === '42703') ({ data, error } = await query('question, answer, company_id'))
  if (error || !data) return []
  const day = warsawToday()
  return (data as unknown as KnowledgeEntry[]).filter(e => knowledgeInForce(e, day))
}

/** Wiedza MiSKi dla firmy ułożona pod pytanie. Błąd bazy (np. brak tabeli) = pusta wiedza. */
export async function loadKnowledge(supabase: SupabaseClient, companyId: string, question = ''): Promise<string> {
  try {
    return knowledgeBlock(await entriesInForce(supabase, companyId), question)
  } catch {
    return ''
  }
}

/** Czy wpis dotyczy tego pytania: co najmniej dwa wspólne słowa z pytaniem wpisu. */
export function knowledgeCovers(entries: readonly KnowledgeEntry[], question: string): boolean {
  const q = knowledgeWords(question)
  q.delete('jak')
  return entries.some(e => {
    const w = knowledgeWords(e.question)
    return [...q].filter(x => w.has(x)).length >= Math.min(2, q.size)
  })
}

/** Odpowiedź administracji ma pierwszeństwo przed gotową odpowiedzią z programu (ready-answers.ts). */
export async function hasAdminKnowledge(supabase: SupabaseClient, companyId: string, question: string) {
  try {
    return knowledgeCovers(await entriesInForce(supabase, companyId), question)
  } catch {
    return false
  }
}
