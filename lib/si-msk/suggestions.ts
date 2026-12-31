import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AT } from '@/lib/si-msk/assistant-actions-texts'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'

/**
 * Etap 5b MiSKi: życzenia i potrzeby użytkowników. MiSKa wyłapuje z rozmowy „fajnie by było…”, „brakuje mi…”, „przydałoby się…”
 * (albo odpowiedź na jej pytanie „czy czegoś Ci brakuje?”) i zapisuje w miska_suggestions → superadmin widzi je w
 * /nimda/sugestie, nadaje status i rozwiązanie; rozwiązanie wraca do osoby wiadomością w okienku MiSKi.
 * Pytanie zadaje sama najwyżej raz na FEEDBACK_EVERY_DAYS dni (miska_user_prefs.feedback_asked_at). Plik identyczny w PL, SK i UA.
 */

export const FEEDBACK_EVERY_DAYS = 14
export const SUGGESTION_KINDS = ['wish', 'need', 'problem', 'help'] as const
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number]
export const SUGGESTION_STATUSES = ['new', 'planned', 'done', 'rejected', 'withdrawn'] as const
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number]

const clean = (s: unknown, max: number) =>
  typeof s === 'string'
    ? s
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : ''

/** Czy w tej odpowiedzi MiSKa może sama zapytać o potrzeby (dłuższa rozmowa, nie pytała od 14 dni). */
export async function shouldAskFeedback(
  db: SupabaseClient,
  userId: string,
  turns: number,
  now = new Date(),
): Promise<boolean> {
  if (turns < 4) return false
  const { data, error } = await db
    .from('miska_user_prefs')
    .select('feedback_asked_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) return false
  const last = data?.feedback_asked_at ? new Date(data.feedback_asked_at as string).getTime() : 0
  return now.getTime() - last > FEEDBACK_EVERY_DAYS * 86400000
}

export async function markFeedbackAsked(db: SupabaseClient, userId: string): Promise<void> {
  await db
    .from('miska_user_prefs')
    .upsert({ user_id: userId, feedback_asked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
}

export async function saveSuggestion(
  db: SupabaseClient,
  s: {
    userId: string
    companyId: string
    text: string
    quote?: string | null
    kind: SuggestionKind
    source: 'context' | 'asked'
  },
): Promise<string> {
  const { data, error } = await db
    .from('miska_suggestions')
    .insert({
      user_id: s.userId,
      company_id: s.companyId,
      text: s.text,
      quote: s.quote || null,
      kind: s.kind,
      source: s.source,
    })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  return String(data.id)
}

/** „Cofnij”: osoba wycofuje własną, jeszcze nierozpatrzoną sugestię. */
export async function withdrawSuggestion(db: SupabaseClient, userId: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false
  const { data, error } = await db
    .from('miska_suggestions')
    .update({ status: 'withdrawn', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .eq('status', 'new')
    .select('id')
  if (error) throw new Error(error.message)
  return !!data?.length
}

export function suggestionTool(o: {
  supabase: SupabaseClient
  companyId: string
  userId: string
  actions: MiskaAssistantAction[]
}) {
  return tool({
    description:
      'Przekazuje zespołowi MiSK życzenie, potrzebę albo problem tej osoby. Użyj, gdy osoba mówi, że czegoś brakuje, „fajnie by było, żeby…”, „przydałoby się…”, ' +
      '„szkoda, że nie można…”, ma problem, którego program nie rozwiązuje, albo odpowiada na Twoje pytanie o potrzeby. Nie zapisuj zwykłych pytań, na które odpowiedziałaś. ' +
      'tekst = jedno zdanie, co osoba chciałaby mieć (w jej języku); cytat = jej słowa. Osoba potwierdza przekazanie przyciskiem „Zapisz” w czacie.',
    inputSchema: z.object({
      tekst: z.string().max(500),
      cytat: z.string().max(500).optional().nullable(),
      rodzaj: z
        .enum(SUGGESTION_KINDS)
        .describe(
          'wish = nowa funkcja, need = usługa / potrzeba firmy, problem = coś przeszkadza, help = potrzebuje pomocy',
        ),
      po_pytaniu: z.boolean().optional().nullable().describe('true, gdy to odpowiedź na Twoje pytanie o potrzeby'),
    }),
    execute: async ({ tekst, cytat, rodzaj, po_pytaniu }) => {
      const text = clean(tekst, 500)
      if (text.length < 5) return { ok: false, blad: 'Za krótko – dopytaj, czego dokładnie potrzebuje.' }
      const id = await saveSuggestion(o.supabase, {
        userId: o.userId,
        companyId: o.companyId,
        text,
        quote: clean(cytat, 500),
        kind: rodzaj,
        source: po_pytaniu ? 'asked' : 'context',
      })
      o.actions.push({ type: 'undoable', op: 'suggestion', arg: id, companyId: o.companyId, label: AT.suggestionSaved })
      return { ok: true, uwaga: 'Przekazane zespołowi MiSK. W czacie jest „Cofnij”.' }
    },
  })
}
