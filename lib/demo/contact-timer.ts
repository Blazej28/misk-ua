/**
 * Kiedy samo pokazać okienko „Porozmawiajmy o Twojej firmie”: po 3 minutach oglądania demo, a po „Nie teraz” jeszcze
 * raz po kolejnych 15 minutach. Potem już nie – zostaje przycisk „Poproś o telefon” na pasku demo.
 * Liczy się tylko czas z widoczną kartą przeglądarki. Stan w localStorage (przetrwa przeładowania strony).
 */
export const FIRST_PROMPT_SECONDS = 3 * 60
export const SECOND_PROMPT_SECONDS = FIRST_PROMPT_SECONDS + 15 * 60

export interface PromptState {
  seconds: number
  shown: number
  done?: boolean
}

export const EMPTY_PROMPT: PromptState = { seconds: 0, shown: 0 }

export function promptDue(s: PromptState): boolean {
  if (s.done) return false
  if (s.shown === 0) return s.seconds >= FIRST_PROMPT_SECONDS
  return s.shown === 1 && s.seconds >= SECOND_PROMPT_SECONDS
}

export const promptKey = (userId: string) => `misk-demo-kontakt:${userId}`

export function readPrompt(userId: string): PromptState {
  try {
    const v = JSON.parse(localStorage.getItem(promptKey(userId)) ?? 'null') as PromptState | null
    return v && typeof v.seconds === 'number' && typeof v.shown === 'number' ? v : EMPTY_PROMPT
  } catch {
    return EMPTY_PROMPT
  }
}

export function writePrompt(userId: string, s: PromptState) {
  try {
    localStorage.setItem(promptKey(userId), JSON.stringify(s))
  } catch {
    /* brak dostępu do pamięci przeglądarki */
  }
}
