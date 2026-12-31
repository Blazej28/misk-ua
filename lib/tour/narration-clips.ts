import { TUTORIALS_CONTENT } from '@/lib/marketing/tutorials'
import { clipId, narrationText, stepNarration } from '@/lib/tour/narration'
import { stepsForLayout, TOURS } from '@/lib/tour/tours'

/** Wszystkie teksty do nagrania głosem MiSKi: samouczki w programie i publiczne pokazy /samouczki. */
export interface NarrationClip {
  id: string
  text: string
  /** Gdzie to słychać (do listy w panelu superadmina). */
  where: string
  kind: 'program' | 'pokazy'
}

function build(): NarrationClip[] {
  const map = new Map<string, NarrationClip>()
  const add = (text: string, where: string, kind: NarrationClip['kind']) => {
    const id = clipId(text)
    if (!map.has(id)) map.set(id, { id, text, where, kind })
  }
  // Oba układy programu; krok bez zmian ma ten sam tekst, więc nagranie jest jedno
  for (const v2 of [false, true])
    for (const t of TOURS)
      stepsForLayout(t, v2).forEach((s, i) =>
        add(stepNarration(s), `${t.title} · krok ${i + 1}${v2 ? ' (nowy układ)' : ''}`, 'program'),
      )
  for (const t of TUTORIALS_CONTENT.tutorials)
    t.scenes.forEach((s, i) => add(narrationText(s.say), `${t.title} · scenka ${i + 1}`, 'pokazy'))
  return [...map.values()]
}

export const NARRATION_CLIPS: readonly NarrationClip[] = build()
const BY_ID = new Map(NARRATION_CLIPS.map(c => [c.id, c]))
export const narrationClip = (id: string) => BY_ID.get(id) ?? null
