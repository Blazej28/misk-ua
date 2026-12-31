import type { IndustryKey } from '@/lib/onboarding/rules'

/**
 * BHP i obowiązki firmy: typy i dobór listy do firmy. Plik czysty (bez React i bazy).
 * Treść (co, dlaczego, przepis): lib/business-duties/content.ts. Profil i odhaczenia firmy: ./store.ts.
 */

/** Przepis, z którego wynika punkt listy. */
export interface LegalRef {
  act: string
  article: string
  url: string
}

/** Cechy firmy zaznaczane na ekranie. Klucze trafiają do bazy, więc ich nie zmieniaj. */
export const TRAITS = {
  lokal: 'Mam lokal, biuro, sklep, halę albo magazyn',
  biuro: 'Praca przy komputerze',
  zdalna: 'Praca zdalna',
  dwor: 'Praca na dworze',
  wysokosc: 'Praca na wysokości (od 1 metra), dachy, drabiny',
  rusztowania: 'Rusztowania',
  wykopy: 'Wykopy',
  maszyny_bud: 'Koparki, ładowarki i inne maszyny budowlane',
  azbest: 'Prace przy azbeście',
  elektryka: 'Instalacje elektryczne, gazowe albo grzewcze',
  spawanie: 'Spawanie, cięcie i prace z ogniem',
  maszyny: 'Maszyny i elektronarzędzia',
  wozki: 'Wózki widłowe',
  udt: 'Podnośniki, dźwigi, windy albo zbiorniki ciśnieniowe',
  dzwiganie: 'Ręczne dźwiganie',
  chemia: 'Farby, kleje, rozpuszczalniki i inna chemia',
  halas: 'Hałas, pył albo drgania',
  wybuch: 'Opary albo pyły, które mogą wybuchnąć (np. lakiernia)',
  auta: 'Samochody osobowe i dostawcze do 3,5 t',
  auta_ciezkie: 'Ciężarówki i zestawy powyżej 3,5 t',
  busy_zagr: 'Busy 2,5–3,5 t jeżdżące za granicę',
  osoby: 'Przewóz osób',
  spedycja: 'Pośrednictwo w przewozie (spedycja)',
  adr: 'Przewóz towarów niebezpiecznych (ADR)',
  paliwa: 'Przewóz albo sprzedaż paliw',
  odpady_transport: 'Przewóz odpadów',
  odpady: 'Odpady inne niż domowe (gruz, oleje, opakowania)',
  zywnosc: 'Żywność albo napoje',
  alkohol: 'Sprzedaż alkoholu',
  nocleg: 'Noclegi',
  internet: 'Sprzedaż przez internet',
  napoje: 'Sprzedaż napojów w butelkach i puszkach',
  elektro: 'Sprzedaż sprzętu elektrycznego',
  klima: 'Serwis klimatyzacji, chłodnictwa albo pomp ciepła',
  naruszenie_skory: 'Zabiegi z przerwaniem skóry (np. tatuaż, manicure, zastrzyki)',
  leczenie: 'Leczenie i rehabilitacja',
  solarium: 'Solarium',
  kosmetyki: 'Produkcja albo import kosmetyków',
  ochrona: 'Ochrona osób i mienia',
} as const
export type Trait = keyof typeof TRAITS

export function isTrait(v: unknown): v is Trait {
  return typeof v === 'string' && Object.hasOwn(TRAITS, v)
}

/** Liczba osób na umowie o pracę: najmniejsza liczba w przedziale. Progi biorą się z przepisów. */
export const STAFF = [
  { min: 0, label: 'Nikogo (tylko ja)' },
  { min: 1, label: '1–9 osób' },
  { min: 10, label: '10–24 osoby' },
  { min: 25, label: '25–49 osób' },
  { min: 50, label: '50–100 osób' },
  { min: 101, label: 'Ponad 100 osób' },
] as const

/** Warunek: cecha firmy albo branża. */
export type When = Trait | `branza:${IndustryKey}`

export interface Duty {
  /** Klucz w bazie: nie zmieniaj po wdrożeniu. */
  id: string
  /** 'bhp' = bezpieczeństwo pracy i pożarowe, 'firma' = pozwolenia, rejestry i inne obowiązki. */
  group: 'bhp' | 'firma'
  /** 'prepare' = do odhaczenia, 'watch' = zasada, o której trzeba pamiętać na co dzień. */
  kind: 'prepare' | 'watch'
  title: string
  text: string
  legal: LegalRef[]
  /** Pasuje, gdy firma ma choć jedną z tych cech (brak = każda firma). */
  when?: When[]
  /** Od ilu osób na etacie (brak = także jednoosobowa firma). */
  staffFrom?: number
  /** Do przedziału zaczynającego się od tylu osób włącznie. */
  staffTo?: number
  /** Punkt z terminem ważności: przy „Mam” można wpisać datę, a program przypomni. */
  expires?: boolean
  /** Ekran programu, w którym to się prowadzi. */
  link?: { href: string; label: string }
}

export interface DutyProfile {
  industry: IndustryKey
  staff: number
  traits: Trait[]
}

export type DutyStatus = 'have' | 'na'
export interface DutyMark {
  status: DutyStatus
  valid_until: string | null
}

/** Cechy typowe dla branży: `on` zaznaczone na start, `more` pokazane od razu do wyboru. Reszta pod „Pokaż inne”. */
export const INDUSTRY_TRAITS: Record<IndustryKey, { on: Trait[]; more: Trait[] }> = {
  budownictwo: {
    on: ['wysokosc', 'rusztowania', 'maszyny', 'dzwiganie', 'chemia', 'halas', 'dwor', 'odpady', 'auta'],
    more: ['wykopy', 'maszyny_bud', 'elektryka', 'spawanie', 'azbest', 'udt', 'klima', 'lokal', 'auta_ciezkie'],
  },
  handel: {
    on: ['lokal', 'dzwiganie', 'odpady'],
    more: ['internet', 'zywnosc', 'napoje', 'alkohol', 'elektro', 'wozki', 'auta', 'biuro', 'paliwa', 'kosmetyki'],
  },
  transport: {
    on: ['auta_ciezkie', 'dzwiganie', 'biuro'],
    more: ['busy_zagr', 'auta', 'adr', 'paliwa', 'odpady_transport', 'osoby', 'spedycja', 'wozki', 'lokal', 'zywnosc'],
  },
  it: { on: ['biuro', 'zdalna'], more: ['lokal', 'internet', 'elektro', 'auta'] },
  gastronomia: {
    on: ['lokal', 'zywnosc', 'maszyny', 'dzwiganie', 'odpady', 'napoje'],
    more: ['alkohol', 'nocleg', 'internet', 'chemia', 'auta', 'dwor'],
  },
  produkcja: {
    on: ['lokal', 'maszyny', 'halas', 'chemia', 'dzwiganie', 'odpady', 'wozki'],
    more: ['udt', 'spawanie', 'wybuch', 'elektryka', 'zywnosc', 'kosmetyki', 'biuro', 'auta', 'internet'],
  },
  motoryzacja: {
    on: ['lokal', 'maszyny', 'udt', 'chemia', 'odpady', 'dzwiganie'],
    more: ['wybuch', 'spawanie', 'klima', 'halas', 'auta', 'internet'],
  },
  uroda: {
    on: ['lokal', 'chemia'],
    more: ['naruszenie_skory', 'leczenie', 'solarium', 'kosmetyki', 'internet', 'biuro'],
  },
  uslugi: {
    on: ['biuro'],
    more: ['lokal', 'auta', 'zdalna', 'dwor', 'chemia', 'wysokosc', 'klima', 'ochrona', 'internet'],
  },
}

export function defaultProfile(industry: IndustryKey): DutyProfile {
  return { industry, staff: 0, traits: [...INDUSTRY_TRAITS[industry].on] }
}

export function dutyApplies(d: Duty, p: DutyProfile): boolean {
  if (d.staffFrom !== undefined && p.staff < d.staffFrom) return false
  if (d.staffTo !== undefined && p.staff > d.staffTo) return false
  if (!d.when) return true
  return d.when.some(w => (w.startsWith('branza:') ? w.slice(7) === p.industry : p.traits.includes(w as Trait)))
}

/** Ile dni przed końcem ważności punkt wraca na listę „Do przygotowania” i przychodzi przypomnienie. */
export const RENEW_DAYS = 30

const DAY = 86_400_000
export function daysTo(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY)
}

export type Bucket = 'todo' | 'watch' | 'have' | 'na'
export interface ChecklistRow {
  duty: Duty
  bucket: Bucket
  mark: DutyMark | null
  /** Dni do końca ważności (ujemne = po terminie); null = bez daty. */
  daysLeft: number | null
}

/**
 * Lista firmy: „Do przygotowania”, „Na co uważać”, „Mam”, „Nie dotyczy”.
 * Punkt odhaczony, którego ważność się skończyła, wraca do „Do przygotowania”.
 */
export function buildChecklist(
  duties: readonly Duty[],
  profile: DutyProfile,
  marks: Readonly<Record<string, DutyMark>>,
  today: string,
): ChecklistRow[] {
  return duties
    .filter(d => dutyApplies(d, profile))
    .map(duty => {
      const mark = marks[duty.id] ?? null
      const daysLeft = mark?.status === 'have' && mark.valid_until ? daysTo(mark.valid_until, today) : null
      let bucket: Bucket = duty.kind === 'watch' ? 'watch' : 'todo'
      if (mark?.status === 'na') bucket = 'na'
      else if (duty.kind === 'prepare' && mark?.status === 'have' && (daysLeft === null || daysLeft >= 0))
        bucket = 'have'
      return { duty, bucket, mark, daysLeft }
    })
}

export interface Progress {
  have: number
  total: number
  percent: number
}
/** Postęp: „Mam” z punktów do odhaczenia (bez „Nie dotyczy” i zasad codziennych). */
export function progress(rows: readonly ChecklistRow[]): Progress {
  const have = rows.filter(r => r.bucket === 'have').length
  const total = have + rows.filter(r => r.bucket === 'todo').length
  return { have, total, percent: total ? Math.round((have / total) * 100) : 100 }
}

/** Profil z żądania: tylko znane wartości; null = zła branża albo liczba osób. */
export function cleanProfile(v: unknown, isIndustry: (x: unknown) => x is IndustryKey): DutyProfile | null {
  const o = (v ?? {}) as Record<string, unknown>
  if (!isIndustry(o.industry) || !STAFF.some(s => s.min === o.staff) || !Array.isArray(o.traits)) return null
  return { industry: o.industry, staff: o.staff as number, traits: [...new Set(o.traits.filter(isTrait))] }
}

/** Data RRRR-MM-DD, która istnieje w kalendarzu i mieści się w rozsądnym zakresie. */
export function isDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/** Kody PKD z danych firmy: lista obiektów { code, name } z rejestru (dawniej same kody). */
export const pkdCodeList = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [])
    .map(k => (typeof k === 'string' ? k : String((k as { code?: unknown } | null)?.code ?? '')))
    .filter(Boolean)
