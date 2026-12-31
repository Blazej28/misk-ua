import { MODULES } from '@/lib/modules'

/**
 * Moduły branżowe „wkrótce” (jeszcze ich nie ma w programie). Onboarding proponuje je klientom,
 * których branża lub opis pasuje, a klient zaznacza „Chcę ten moduł”. Superadmin widzi ranking
 * zainteresowania w /nimda/onboarding → „Potrzeby klientów” i na tej podstawie planuje nowe moduły.
 *
 * Gdy moduł powstanie: dopisz go do lib/modules i ONBOARDING_MODULES, a stąd usuń. Wcześniejsze zaznaczenia klientów
 * zostają w raporcie potrzeb z oznaczeniem „już działa”. Pusta lista jest w porządku: sekcje „Wkrótce” wtedy znikają.
 */

export interface UpcomingModule {
  key: string
  label: string
  hint: string
  /** Початки кодів КВЕД (напр. '45.20', '96'), для яких пропонуємо модуль. */
  codes: string[]
  /** Słowa w opisie klienta (bez polskich znaków, małe litery). */
  words: RegExp
}

export const UPCOMING_MODULES: UpcomingModule[] = []

const byKey = new Map(UPCOMING_MODULES.map(m => [m.key, m]))

export function isUpcomingKey(v: unknown): v is string {
  return typeof v === 'string' && byKey.has(v)
}

export function upcomingModule(key: string): UpcomingModule | null {
  return byKey.get(key) ?? null
}

export function upcomingLabel(key: string): string {
  return byKey.get(key)?.label ?? MODULES.find(m => m.key === key)?.label ?? key
}

export interface UpcomingProposal {
  key: string
  reason: string
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

const codeDigits = (c: string) => c.replace(/\D/g, '')

/** Czy kod PKD (np. '45.20.Z', '4520Z') zaczyna się od prefiksu z katalogu (np. '45.20', '45'). */
export function codeMatches(code: string, prefix: string): boolean {
  const c = codeDigits(code)
  const p = codeDigits(prefix)
  return !!c && !!p && c.startsWith(p)
}

/**
 * Moduły „wkrótce” pasujące do firmy: z opisu (mocniejszy sygnał) i z kodów PKD.
 * `ai` to klucze wskazane przez AI z powodem (mają pierwszeństwo).
 */
export function proposeUpcoming(
  description: string,
  codes: string[],
  ai: Record<string, string> = {},
  catalog: UpcomingModule[] = UPCOMING_MODULES,
): UpcomingProposal[] {
  const text = norm(description)
  const out: UpcomingProposal[] = []
  for (const m of catalog) {
    if (ai[m.key]) out.push({ key: m.key, reason: ai[m.key] })
    else if (m.words.test(text)) out.push({ key: m.key, reason: 'Випливає з вашого опису діяльності.' })
    else if (codes.some(c => m.codes.some(p => codeMatches(c, p))))
      out.push({ key: m.key, reason: 'Відповідає коду КВЕД вашої фірми.' })
  }
  return out
}
