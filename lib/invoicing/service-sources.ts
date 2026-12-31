import { COUNTERS, documentsTotal, type CounterKey, type Counts } from '@/lib/office/counters-core'
import { shiftMonth } from '@/lib/months'
import { round2 } from '@/lib/utils'

/**
 * Pozycje cyklicznej faktury biura dla klienta: stała kwota albo ilość liczona co miesiąc
 * (dokumenty przekazane do obróbki, liczniki z „Liczniki dokumentów”, dodatkowy czas, spotkania).
 * Czyste funkcje (bez bazy), używane w oknie ustawień, podglądzie i przy wystawianiu.
 * Testy: tests/service-sources.test.ts
 */

export type ServiceSource = 'fixed' | 'documents' | 'extra_time' | 'meetings' | 'program_time' | CounterKey

export interface ServiceSourceDef {
  key: ServiceSource
  label: string
  unit: string
  /** Domyślna nazwa pozycji na fakturze. */
  name: string
  hint: string
}

const COUNTER_SOURCES: ServiceSourceDef[] = COUNTERS.filter(c => c.key !== 'corrections').map(c => ({
  key: c.key,
  label: c.label,
  unit: 'шт.',
  name: `${c.label} – {okres}`,
  hint: c.hint,
}))

export const SERVICE_SOURCES: ServiceSourceDef[] = [
  {
    key: 'fixed',
    label: 'Stała kwota',
    unit: 'посл.',
    name: 'Бухгалтерські послуги за {okres}',
    hint: 'Ta sama ilość i cena co miesiąc.',
  },
  {
    key: 'documents',
    label: 'Dokumenty do obróbki',
    unit: 'шт.',
    name: 'Документи понад абонемент – {okres}',
    hint: 'Dokumenty razem z „Liczniki dokumentów”: faktury sprzedaży i zakupu, inne dokumenty, raporty kasy fiskalnej.',
  },
  {
    key: 'extra_time',
    label: 'Dodatkowy czas pracy (h)',
    unit: 'год',
    name: 'Додаткова робота бюро – {okres}',
    hint: 'Wpisy „Telefon / rozmowa” i „Inna praca” z Czas pracy i rentowność (bez czasu liczonego automatycznie w programie).',
  },
  {
    key: 'meetings',
    label: 'Spotkania (h)',
    unit: 'год',
    name: 'Зустрічі з клієнтом – {okres}',
    hint: 'Wpisy „Spotkanie” z Czas pracy i rentowność.',
  },
  {
    key: 'program_time',
    label: 'Czas w programie (h)',
    unit: 'год',
    name: 'Робота бюро в програмі – {okres}',
    hint: 'Czas z licznika u góry ekranu, zatwierdzony do faktury w Czas pracy i rentowność → „Rentowność klientów”.',
  },
  ...COUNTER_SOURCES,
]

export const SOURCE_BY_KEY = new Map(SERVICE_SOURCES.map(s => [s.key, s]))

export const isServiceSource = (v: unknown): v is ServiceSource =>
  typeof v === 'string' && SOURCE_BY_KEY.has(v as ServiceSource)

export const isVariable = (source: ServiceSource | undefined | null) => !!source && source !== 'fixed'

/** Liczniki liczą całe miesiące, więc faktura co tydzień naliczyłaby ten sam miesiąc kilka razy (BIL-05). */
export const WEEKLY_VARIABLE_ERROR =
  'Pozycje liczone z liczników (dokumenty, czas, spotkania) nie działają co tydzień, bo liczą cały miesiąc. Wybierz „co miesiąc”, „co kwartał” albo „co rok”.'

/** Liczby zmierzone w okresie rozliczenia dla jednego klienta. */
export type Measured = Partial<Record<ServiceSource, number>>

/** Liczniki dokumentów + minuty z wpisów czasu → ilości dla każdego źródła. */
export function measuredFrom(
  counts: Counts,
  extraMinutes: number,
  meetingMinutes: number,
  approvedProgramMinutes = 0,
): Measured {
  const out: Measured = {
    documents: documentsTotal(counts),
    extra_time: hours(extraMinutes),
    meetings: hours(meetingMinutes),
    program_time: hours(approvedProgramMinutes),
  }
  for (const c of COUNTER_SOURCES) out[c.key] = counts[c.key as CounterKey] ?? 0
  return out
}

/** Minuty → godziny z dokładnością do kwadransa w górę (jak zwykle liczą biura). */
export function hours(minutes: number): number {
  if (!(minutes > 0)) return 0
  return Math.ceil(minutes / 15) / 4
}

/**
 * Miesiące, za które liczymy ilości: miesiące przed miesiącem wystawienia
 * (miesięcznie: poprzedni miesiąc; kwartalnie: 3 poprzednie; rocznie: 12 poprzednich). Harmonogram „co N lat” rozlicza
 * wszystkie swoje miesiące: ucięcie listy zostawiłoby najnowsze miesiące bez faktury.
 */
export function billingMonths(issueDate: string, frequency: string, interval = 1): string[] {
  const n = (frequency === 'quarterly' ? 3 : frequency === 'yearly' ? 12 : 1) * Math.max(1, interval || 1)
  const issueMonth = issueDate.slice(0, 7)
  return Array.from({ length: n }, (_, i) => shiftMonth(issueMonth, -(n - i)))
}

export interface QtyItem {
  source?: ServiceSource | null
  quantity: number
  included?: number | null
}

/** Ile jednostek jest w abonamencie za cały okres: limit jest na miesiąc, okres ma `months` miesięcy. */
export function includedFor(item: Pick<QtyItem, 'included'>, months = 1): number {
  return round2(Math.max(0, Number(item.included ?? 0) || 0) * Math.max(1, months))
}

/**
 * Pary pozycji, które liczą te same rzeczy: „Dokumenty do obróbki” to suma faktur sprzedaży, zakupu, innych dokumentów
 * i raportów kasy, więc obok nich naliczyłyby opłatę dwa razy (BIL-05). Zwraca nazwy do ostrzeżenia.
 */
export function overlappingSources(items: { source?: ServiceSource | null }[]): string[] {
  const used = items.map(i => i.source).filter((s): s is ServiceSource => isVariable(s))
  const twice = used.filter((s, i) => used.indexOf(s) !== i)
  const inDocuments = used.includes('documents') ? used.filter(s => COUNTERS.some(c => c.key === s && c.document)) : []
  return [...new Set([...twice, ...inDocuments])].map(s => SOURCE_BY_KEY.get(s)?.label ?? s)
}

/** Ilość na fakturze: stała pozycja ma swoją ilość; zmienna to zmierzona ilość minus wliczona w abonament (nie mniej niż 0). */
export function lineQuantity(item: QtyItem, measured: Measured, months = 1): number {
  if (!isVariable(item.source)) return item.quantity
  const m = Number(measured[item.source as ServiceSource] ?? 0)
  const q = m - includedFor(item, months)
  return q > 0 ? Math.round(q * 10000) / 10000 : 0
}
