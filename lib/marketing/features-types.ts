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

/** Nagłówek jednej ze stron (/funkcje, /funkcje/dla-ksiegowych, /funkcje/dla-firm). */
export interface FeaturesHero {
  label: string
  title: string
  titleEm: string
  lead: string
}

/** Karta na stronie /funkcje prowadząca do jednej z dwóch stron. */
export interface FeaturesCard {
  label: string
  title: string
  text: string
  cta: string
}

export interface FeaturesContent {
  /** Atrybut lang strony. */
  lang: string
  meta: { title: string; description: string }
  brand: { small: string; big: string; home: string }
  nav: { all: string; accountant: string; client: string; upcoming: string; text: string; login: string; register: string }
  /** Meta i nagłówki dwóch osobnych stron do wysyłania. */
  pages: {
    accountant: { meta: { title: string; description: string }; hero: FeaturesHero }
    client: { meta: { title: string; description: string }; hero: FeaturesHero }
    accountantCard: FeaturesCard
    clientCard: FeaturesCard
    /** Nagłówek listy wszystkich modułów na stronie dla księgowych. */
    clientsTitle: string
    clientsLead: string
    shareLabel: string
  }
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

/**
 * Adresy stron do wysyłania – w języku tej wersji (życzenie użytkownika 7.12.2026).
 * Stare polskie adresy (/funkcje, /funkcje/dla-ksiegowych, /funkcje/dla-firm, /funkcje/tekst?dla=…)
 * przekierowują tu (next.config.mjs, OLD_FEATURES_REDIRECTS).
 */
export const FEATURES_PATHS = {
  index: '/funktsii',
  ksiegowa: '/funktsii/dlia-bukhhalteriv',
  klient: '/funktsii/dlia-firm',
  /** Wersja tekstowa (Markdown) i jej parametr: /funktsii/tekst?dlia=bukhhalteriv|firm. */
  text: '/funktsii/tekst',
  param: 'dlia',
  value: { ksiegowa: 'bukhhalteriv', klient: 'firm' },
  /** true: strona główna pokazuje od razu obie części (księgowa + firma) – jeden link do wysyłania. */
  onePage: true as boolean,
  /** Kotwice sekcji na stronach. */
  anchor: { functions: 'funktsii', clientModules: 'moduli-kliientiv' },
} as const

/** Adres wersji tekstowej dla odbiorcy (bez parametru = wszystko). */
export function featuresTextPath(audience: FeaturesAudience): string {
  if (audience === 'wszystko') return FEATURES_PATHS.text
  return `${FEATURES_PATHS.text}?${FEATURES_PATHS.param}=${FEATURES_PATHS.value[audience]}`
}

export function featuresPath(audience: FeaturesAudience): string {
  return audience === 'ksiegowa' ? FEATURES_PATHS.ksiegowa : audience === 'klient' ? FEATURES_PATHS.klient : FEATURES_PATHS.index
}
