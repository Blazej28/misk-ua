/** Rodzaj projektu (kolumna projects.kind): do czego przypisuje się koszty z faktur i WZ. */
export const PROJECT_KINDS = ['project', 'site', 'order', 'workplace', 'lodging', 'cost_center', 'it'] as const
export type ProjectKind = (typeof PROJECT_KINDS)[number]

export const PROJECT_KIND_LABEL: Record<ProjectKind, string> = {
  project: 'Projekt',
  site: 'Budowa',
  order: 'Zlecenie',
  workplace: 'Miejsce pracy',
  lodging: 'Nocleg',
  cost_center: 'Centrum kosztów',
  it: 'Projekt informatyczny',
}

export function projectKindOf(v: unknown): ProjectKind {
  return (PROJECT_KINDS as readonly string[]).includes(String(v)) ? (v as ProjectKind) : 'project'
}

/** Pole formularza projektu, które zależy od rodzaju (etykieta i miejsce: na wierzchu albo pod „Więcej szczegółów”). */
export type ProjectFormField = 'buyer' | 'contract' | 'site' | 'retention'

export interface ProjectKindForm {
  namePh: string
  buyer: string
  buyerNip: string
  contract: string
  site: string
  sitePh: string
  start: string
  end: string
  /** Pola pokazane od razu; reszta jest pod „Więcej szczegółów” (wartości zostają i zapisują się). */
  main: ProjectFormField[]
}

/** Formularz „Nowy projekt” dopasowany do rodzaju: budowlane słowa i pola tylko przy „Budowie”. */
export const PROJECT_KIND_FORM: Record<ProjectKind, ProjectKindForm> = {
  project: {
    namePh: 'np. Wdrożenie sklepu internetowego',
    buyer: 'Klient (zamawiający)',
    buyerNip: 'NIP klienta',
    contract: 'Numer umowy lub zamówienia',
    site: 'Miejsce realizacji',
    sitePh: 'adres, jeśli projekt ma swoje miejsce',
    start: 'Data rozpoczęcia',
    end: 'Planowane zakończenie',
    main: ['buyer'],
  },
  site: {
    namePh: 'np. Budynek biurowy ul. Leśna 5',
    buyer: 'Inwestor (zamawiający)',
    buyerNip: 'NIP inwestora',
    contract: 'Numer umowy',
    site: 'Adres budowy',
    sitePh: 'ulica, numer, miejscowość',
    start: 'Data rozpoczęcia',
    end: 'Data zakończenia (odbioru)',
    main: ['buyer', 'contract', 'site', 'retention'],
  },
  order: {
    namePh: 'np. Montaż klimatyzacji – Kowalski',
    buyer: 'Zleceniodawca',
    buyerNip: 'NIP zleceniodawcy',
    contract: 'Numer zlecenia',
    site: 'Miejsce wykonania',
    sitePh: 'ulica, numer, miejscowość',
    start: 'Data rozpoczęcia',
    end: 'Termin wykonania',
    main: ['buyer', 'contract'],
  },
  workplace: {
    namePh: 'np. Magazyn Radom, Hala 2',
    buyer: 'Firma, u której pracują ludzie',
    buyerNip: 'NIP firmy',
    contract: 'Numer umowy',
    site: 'Adres miejsca pracy',
    sitePh: 'ulica, numer, miejscowość',
    start: 'Od kiedy',
    end: 'Do kiedy (jeśli wiadomo)',
    main: ['buyer', 'site'],
  },
  lodging: {
    namePh: 'np. Hostel Radom, Mieszkanie ul. Polna 3',
    buyer: 'Wynajmujący',
    buyerNip: 'NIP wynajmującego',
    contract: 'Numer umowy najmu',
    site: 'Adres noclegu',
    sitePh: 'ulica, numer, miejscowość',
    start: 'Najem od',
    end: 'Najem do (jeśli wiadomo)',
    main: ['buyer', 'site'],
  },
  cost_center: {
    namePh: 'np. Samochody firmowe, Biuro',
    buyer: 'Klient (jeśli dotyczy)',
    buyerNip: 'NIP klienta',
    contract: 'Numer umowy',
    site: 'Lokalizacja',
    sitePh: 'np. adres biura lub magazynu',
    start: 'Od kiedy',
    end: 'Do kiedy (jeśli wiadomo)',
    main: [],
  },
  it: {
    namePh: 'np. Aplikacja mobilna, Portal klienta',
    buyer: 'Klient (jeśli dotyczy)',
    buyerNip: 'NIP klienta',
    contract: 'Numer umowy lub zamówienia',
    site: 'Lokalizacja',
    sitePh: 'adres, jeśli projekt ma swoje miejsce',
    start: 'Data rozpoczęcia',
    end: 'Planowane zakończenie (jeśli wiadomo)',
    main: [],
  },
}

/** Kraj realizacji projektu (kolumna projects.country, migracja 469): kod ISO; pusty = Polska. */
export const PROJECT_COUNTRIES: { code: string; label: string }[] = [
  { code: 'DE', label: 'Niemcy' },
  { code: 'AT', label: 'Austria' },
  { code: 'BE', label: 'Belgia' },
  { code: 'CZ', label: 'Czechy' },
  { code: 'DK', label: 'Dania' },
  { code: 'FR', label: 'Francja' },
  { code: 'NL', label: 'Holandia' },
  { code: 'LT', label: 'Litwa' },
  { code: 'NO', label: 'Norwegia' },
  { code: 'SK', label: 'Słowacja' },
  { code: 'CH', label: 'Szwajcaria' },
  { code: 'SE', label: 'Szwecja' },
  { code: 'UA', label: 'Ukraina' },
  { code: 'GB', label: 'Wielka Brytania' },
]

/** Kod kraju z formularza albo odczytu AI („DE”, „Niemcy”, „Deutschland”); Polska i nieznane = null. */
export function projectCountryOf(v: unknown): string | null {
  const s = String(v ?? '')
    .trim()
    .toLowerCase()
  if (!s) return null
  const byCode = PROJECT_COUNTRIES.find(c => c.code.toLowerCase() === s)
  if (byCode) return byCode.code
  const byName = PROJECT_COUNTRIES.find(c => c.label.toLowerCase() === s)
  if (byName) return byName.code
  const alias: Record<string, string> = {
    deutschland: 'DE',
    germany: 'DE',
    österreich: 'AT',
    austria: 'AT',
    netherlands: 'NL',
    nederland: 'NL',
    belgium: 'BE',
    france: 'FR',
    czechia: 'CZ',
    'czech republic': 'CZ',
    slovakia: 'SK',
    switzerland: 'CH',
    schweiz: 'CH',
    sweden: 'SE',
    norway: 'NO',
    denmark: 'DK',
    lithuania: 'LT',
    ukraine: 'UA',
    'united kingdom': 'GB',
  }
  return alias[s] ?? null
}

export const projectCountryLabel = (code: string | null | undefined) =>
  code ? (PROJECT_COUNTRIES.find(c => c.code === code)?.label ?? code) : 'Polska'
