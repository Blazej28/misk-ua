/**
 * Typy publicznej strony „Funkcje” (/funkcje) i jej wersji tekstowej (/funkcje/tekst).
 * Plik wspólny dla wersji PL, SK i UA – treść każdej wersji jest w lib/marketing/features.ts.
 */

export interface FeatureItem {
  /** Nazwa funkcji tak, jak widać ją w programie. */
  name: string
  /** Co robi, prostym językiem. */
  text: string
  /** Gdzie jest w menu (opcjonalnie). */
  where?: string
}

export interface FeatureGroup {
  id: string
  title: string
  lead?: string
  items: FeatureItem[]
}

/** Wiersz tabeli oszczędności czasu księgowej (szacunek na jednego klienta miesięcznie). */
export interface SavingsRow {
  firm: string
  docs: string
  office: string
  misk: string
  saved: string
  pct: string
}

export interface BreakdownRow {
  task: string
  office: string
  misk: string
  how: string
}

export interface FeaturesContent {
  /** Atrybut lang strony. */
  lang: string
  meta: { title: string; description: string }
  brand: { small: string; big: string; home: string }
  nav: { accountant: string; client: string; upcoming: string; text: string; login: string; register: string }
  hero: {
    label: string
    title: string
    titleEm: string
    lead: string
    ctaAccountant: string
    ctaClient: string
    ctaText: string
  }
  /** Kafelki z najważniejszymi liczbami (pasek pod nagłówkiem). */
  highlights: { value: string; label: string }[]
  accountant: {
    label: string
    title: string
    lead: string
    savingsTitle: string
    savingsHead: [string, string, string, string, string, string]
    savings: SavingsRow[]
    savingsNote: string
    breakdownTitle: string
    breakdownHead: [string, string, string, string]
    breakdown: BreakdownRow[]
    disclaimer: string
    featuresTitle: string
    groups: FeatureGroup[]
  }
  client: {
    label: string
    title: string
    lead: string
    groups: FeatureGroup[]
  }
  upcoming?: { label: string; title: string; lead: string; items: FeatureItem[] }
  textVersion: {
    title: string
    lead: string
    copyAccountant: string
    copyClient: string
    copyAll: string
    open: string
    copied: string
    copyError: string
    /** Nagłówek pliku tekstowego, np. „MiSK – funkcje programu (stan na …)”. */
    docTitle: string
    whereLabel: string
    sourceLine: string
  }
  contact: { title: string; lead: string; email: string; slogan: string; register: string; demo: string }
  /** Data ostatniej aktualizacji listy (pokazywana na stronie i w wersji tekstowej). */
  updated: string
  updatedLabel: string
}

export type FeaturesAudience = 'ksiegowa' | 'klient' | 'wszystko'
