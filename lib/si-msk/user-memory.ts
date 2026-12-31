import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { AT } from '@/lib/si-msk/assistant-actions-texts'
import { cardText } from '@/lib/si-msk/pending-writes-core'
import { withTarget, type WriteTarget } from '@/lib/si-msk/pending-target'
import type { MiskaAssistantAction } from '@/lib/si-msk/assistant-actions-core'

/**
 * Etap 10: pamięć preferencji osoby (miska_user_prefs.memory) i „pytaj przed każdą zmianą” (ask_first).
 * Zapamiętane rzeczy trafiają do promptu MiSKI w każdej rozmowie tej osoby. Plik identyczny w PL, SK i UA.
 */
export const MEMORY_MAX = 20
export interface UserMemory {
  items: string[]
  askFirst: boolean
}

export function cleanMemoryItem(s: string) {
  return s.replace(/\s+/g, ' ').trim().slice(0, 200)
}

export function addMemory(items: string[], text: string): string[] {
  const t = cleanMemoryItem(text)
  if (!t) return items
  const rest = items.filter(x => x.toLowerCase() !== t.toLowerCase())
  return [...rest, t].slice(-MEMORY_MAX)
}

/** Usuwa pozycję po numerze (1…) albo po fragmencie tekstu. Zwraca nową listę i usunięty tekst. */
export function removeMemory(items: string[], what: string): { items: string[]; removed: string | null } {
  const n = Number(what)
  let i = Number.isInteger(n) && n >= 1 && n <= items.length ? n - 1 : -1
  if (i < 0) {
    const q = what.trim().toLowerCase()
    i = q.length >= 3 ? items.findIndex(x => x.toLowerCase().includes(q)) : -1
  }
  if (i < 0) return { items, removed: null }
  return { items: items.filter((_, k) => k !== i), removed: items[i] }
}

export function memoryRule(m: UserMemory): string {
  const parts: string[] = []
  if (m.items.length)
    parts.push(
      `13d. Ta osoba prosiła, żebyś zapamiętała (stosuj to w odpowiedziach, chyba że teraz mówi inaczej):\n${m.items.map(x => `- ${x}`).join('\n')}`,
    )
  if (m.askFirst)
    parts.push(
      '13e. Ta osoba włączyła „pytaj przed każdą zmianą”: zanim wywołasz narzędzie, które coś zmienia (przypomnienie, poranny brief, „w porządku” przy ostrzeżeniu, wstrzymanie przypomnień, sugestia, przełączenie firmy, pamięć), zapytaj krótko „Czy mam …?” i wywołaj je dopiero po „tak”.',
    )
  return parts.join('\n')
}

export async function getMemory(db: SupabaseClient, userId: string): Promise<UserMemory> {
  const { data, error } = await db
    .from('miska_user_prefs')
    .select('memory, ask_first')
    .eq('user_id', userId)
    .maybeSingle()
  if (error || !data) return { items: [], askFirst: false }
  const items = Array.isArray(data.memory)
    ? (data.memory as unknown[]).filter((x): x is string => typeof x === 'string')
    : []
  return { items, askFirst: data.ask_first === true }
}

export async function setMemory(
  db: SupabaseClient,
  userId: string,
  patch: Partial<{ memory: string[]; ask_first: boolean }>,
) {
  const { error } = await db
    .from('miska_user_prefs')
    .upsert({ user_id: userId, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  if (error) throw new Error(error.message)
}

export function memoryTool(o: {
  supabase: SupabaseClient
  userId: string
  companyId: string
  actions: MiskaAssistantAction[]
  labels: { saved: (t: string) => string; forgot: (t: string) => string; askFirst: (on: boolean) => string }
}) {
  const NONE = { ok: false, blad: 'Nie ma tego w pamięci – pokaż listę.' }
  const forget = async (m: UserMemory, text: string) => {
    await setMemory(o.supabase, o.userId, { memory: m.items.filter(x => x !== text) })
    o.actions.push({
      type: 'undoable',
      op: 'memory-restore',
      arg: text,
      companyId: o.companyId,
      label: o.labels.forgot(text),
    })
    return { ok: true, zapomniane: text }
  }
  const base = tool({
    description:
      'Pamięć MiSKi o tej osobie (preferencje). „Zapamiętaj, że…”, „mów do mnie po imieniu”, „zawsze podawaj kwoty brutto”, „moja księgowa to Anna” – akcja „zapamietaj” (krótko, w 3. osobie, np. „Woli kwoty brutto”). ' +
      '„Co o mnie pamiętasz?” – „lista”. „Zapomnij o …” – „zapomnij” (numer z listy albo fragment). „Pytaj mnie przed każdą zmianą” / „nie pytaj” – „pytaj_zawsze” / „nie_pytaj”. Każdą zmianę można cofnąć.',
    inputSchema: z.object({
      akcja: z.enum(['zapamietaj', 'lista', 'zapomnij', 'pytaj_zawsze', 'nie_pytaj']),
      tekst: z.string().max(300).optional().nullable(),
    }),
    execute: async ({ akcja, tekst }) => {
      const m = await getMemory(o.supabase, o.userId)
      if (akcja === 'lista')
        return m.items.length
          ? `Zapamiętane (${m.items.length}/${MEMORY_MAX}):\n${m.items.map((x, i) => `${i + 1}. ${x}`).join('\n')}\nPytaj przed zmianą: ${m.askFirst ? 'tak' : 'nie'}`
          : `Nic jeszcze nie zapamiętano. Pytaj przed zmianą: ${m.askFirst ? 'tak' : 'nie'}`
      if (akcja === 'pytaj_zawsze' || akcja === 'nie_pytaj') {
        const on = akcja === 'pytaj_zawsze'
        await setMemory(o.supabase, o.userId, { ask_first: on })
        o.actions.push({
          type: 'undoable',
          op: 'ask-first',
          arg: m.askFirst ? '1' : '0',
          companyId: o.companyId,
          label: o.labels.askFirst(on),
        })
        return { ok: true, pytaj_przed_zmiana: on }
      }
      const t = cleanMemoryItem(tekst ?? '')
      if (!t) return { ok: false, blad: 'Podaj, co zapamiętać / zapomnieć.' }
      if (akcja === 'zapamietaj') {
        if (m.items.length >= MEMORY_MAX && !m.items.some(x => x.toLowerCase() === t.toLowerCase()))
          return { ok: false, blad: `Pamięć jest pełna (${MEMORY_MAX}). Zaproponuj usunięcie czegoś z listy.` }
        await setMemory(o.supabase, o.userId, { memory: addMemory(m.items, t) })
        o.actions.push({
          type: 'undoable',
          op: 'memory-forget',
          arg: t,
          companyId: o.companyId,
          label: o.labels.saved(t),
        })
        return { ok: true, zapamietane: t }
      }
      const r = removeMemory(m.items, t)
      return r.removed ? forget(m, r.removed) : NONE
    },
  })
  type Args = { akcja: string; tekst?: string | null }
  return withTarget(base, {
    // „Zapomnij punkt 3”: na karcie treść pozycji, a po „Zapisz” znika dokładnie ona, nie to, co jest teraz trzecie
    prepare: async ({ akcja, tekst }: Args) => {
      if (akcja !== 'zapomnij') return null
      const r = removeMemory((await getMemory(o.supabase, o.userId)).items, cleanMemoryItem(tekst ?? ''))
      return r.removed
        ? { question: AT.pw.memoryForget(cardText(r.removed, 200)), target: { text: r.removed } }
        : { result: NONE }
    },
    runTarget: async (_a: Args, target: WriteTarget) => {
      const m = await getMemory(o.supabase, o.userId)
      const text = String(target.text)
      return m.items.includes(text) ? forget(m, text) : NONE
    },
  })
}
