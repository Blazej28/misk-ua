/**
 * Prowadzenie krok po kroku (MISK Brain 360, pkt 12): MiSKa układa listę kroków z opisu aplikacji,
 * okienko czatu pokazuje ją jako kartę z odhaczaniem i przyciskiem „Otwórz” przy kroku z ekranem.
 * Część bez Reacta i bazy – do testów.
 */
export interface GuideStep {
  text: string
  /** Ekran do otwarcia przy tym kroku (tylko z menu tej osoby); null = krok bez ekranu */
  href: string | null
}

export interface GuidePlan {
  title: string
  steps: GuideStep[]
}

export const GUIDE_LIMITS = { minSteps: 2, maxSteps: 8, text: 220, title: 80 }

const clean = (v: unknown, max: number) =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : ''

/**
 * Plan od modelu → bezpieczny plan albo null. `resolveHref` zwraca adres ekranu, gdy wolno go otworzyć tej osobie
 * (jak otworz_ekran), inaczej null – wtedy krok zostaje, ale bez przycisku „Otwórz”.
 */
export function cleanGuidePlan(
  raw: { cel?: unknown; kroki?: unknown },
  resolveHref: (href: string) => string | null,
): GuidePlan | null {
  const title = clean(raw.cel, GUIDE_LIMITS.title)
  const list = Array.isArray(raw.kroki) ? raw.kroki : []
  const steps: GuideStep[] = []
  for (const k of list.slice(0, GUIDE_LIMITS.maxSteps)) {
    const text = clean((k as { tekst?: unknown })?.tekst, GUIDE_LIMITS.text)
    if (!text) continue
    const path = clean((k as { sciezka?: unknown })?.sciezka, 300)
    steps.push({ text, href: path ? resolveHref(path) : null })
  }
  if (!title || steps.length < GUIDE_LIMITS.minSteps) return null
  return { title, steps }
}

/** Numer bieżącego kroku: pierwszy nieodhaczony; -1 gdy wszystkie zrobione. */
export function currentStep(plan: GuidePlan, done: readonly number[]): number {
  for (let i = 0; i < plan.steps.length; i++) if (!done.includes(i)) return i
  return -1
}

/** Odhaczenie / cofnięcie odhaczenia kroku (lista posortowana, bez duplikatów). */
export function toggleStep(done: readonly number[], i: number): number[] {
  return (done.includes(i) ? done.filter(x => x !== i) : [...done, i]).sort((a, b) => a - b)
}
