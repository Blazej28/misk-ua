import { APP_TIME_ZONE } from '@/lib/country'

/**
 * Historia pojazdów (detailing, myjnie, oklejanie, konserwacja podwozia, wygłuszanie) – część czysta (bez bazy).
 * Pojazd = numer rejestracyjny. Każdy wpis to jedna usługa: rodzaj, data, przebieg, opis, zdjęcia przed/po,
 * faktura albo rachunek, gwarancja i termin następnej wizyty.
 */

export const MODULE_KEY = 'vehicle_history' as const

export const ENTRY_KINDS = [
  'wash',
  'interior',
  'polish',
  'coating',
  'wrap',
  'tint',
  'underbody',
  'soundproof',
  'install',
  'repair',
  'inspection',
  'other',
] as const
export type EntryKind = (typeof ENTRY_KINDS)[number]

export const KIND_LABEL: Record<EntryKind, string> = {
  wash: 'Mycie',
  interior: 'Sprzątanie i pranie wnętrza',
  polish: 'Polerowanie / korekta lakieru',
  coating: 'Powłoka ceramiczna / wosk',
  wrap: 'Oklejanie / folia PPF',
  tint: 'Przyciemnianie szyb',
  underbody: 'Konserwacja podwozia',
  soundproof: 'Wygłuszenie',
  install: 'Montaż elementów / akcesoriów',
  repair: 'Drobna naprawa',
  inspection: 'Przegląd / kontrola powłoki',
  other: 'Inna usługa',
}

/**
 * Słowa z wiadomości (małe litery, bez polskich znaków; początek słowa) → rodzaj usługi.
 * Kolejność ma znaczenie: pierwsze trafienie wygrywa („pranie tapicerki” to wnętrze, nie mycie).
 */
const KIND_WORDS: [EntryKind, RegExp][] = [
  ['underbody', /\b(konserwac\w* podwoz|podwoz|antykoroz|zabezpieczeni\w* podwoz|baranek|rust ?proof)/],
  ['soundproof', /\b(wyglusz|wyciszen|mata? wyglusz|maty wyglusz)/],
  ['wrap', /\b(oklej|folia|folie|folii|ppf|zmian\w* kolor|wrap|dechroming|dechrom)/],
  ['tint', /\b(przyciemn|tint)/],
  ['coating', /\b(powlok|ceramik|ceramiczn|wosk|kwarc|grafen|sealant)/],
  ['polish', /\b(poler|korekt\w* lakier|one ?step|swirl)/],
  ['install', /\b(montaz|zamontow|instalac|kamer\w* cofan|czujnik\w* parkow|hak|dywanik|akcesori)/],
  ['repair', /\b(napraw|wymian\w*|usterk|reperac|lakierowan\w* zaprawk|zaprawk|wgniec|pdr)/],
  ['inspection', /\b(przeglad|kontrol\w* powlok|serwis powlok|odswiezeni\w* powlok)/],
  ['interior', /\b(sprzat|odkurz|pranie|prania|tapicer|wnetrz|ozon|skor\w*|czyszczeni\w* wnetrz)/],
  ['wash', /\b(myci|myjk|umyt|myjni|wash|mycie)/],
]

export const STAGES = ['before', 'after', 'damage', 'document', 'other'] as const
export type Stage = (typeof STAGES)[number]
export const STAGE_LABEL: Record<Stage, string> = {
  before: 'Przed',
  after: 'Po',
  damage: 'Uszkodzenia przy przyjęciu',
  document: 'Faktura / rachunek',
  other: 'Inne',
}

export const isKind = (v: unknown): v is EntryKind =>
  typeof v === 'string' && (ENTRY_KINDS as readonly string[]).includes(v)
export const isStage = (v: unknown): v is Stage => typeof v === 'string' && (STAGES as readonly string[]).includes(v)
export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)

/** Tekst do prostych reguł: małe litery, bez polskich znaków, pojedyncze spacje. */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Numer rejestracyjny w jednym zapisie: wielkie litery, bez spacji i myślników (np. „wx 123ab” → „WX123AB”). */
export function normPlate(v: unknown): string {
  return String(v ?? '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12)
}

/** Słowa, które ze spacją wyglądają jak początek tablicy („po 12345”, „zł 1200”, „nr 12345”) – pisane małymi literami. */
const WORDS_BEFORE_NUMBER = new Set(['PO', 'ZA', 'NA', 'DO', 'OD', 'ZL', 'KM', 'NR', 'TEL', 'ROK', 'GODZ', 'FV', 'FA'])
/** Nigdy nie są tablicą: waluty, skróty i modele aut z cyframi („BMW 320D”, „GLC300”, „CLA 200”, „PPF 2024”). */
const NEVER_PLATE = new Set([
  'PLN',
  'EUR',
  'VAT',
  'DOT',
  'PPF',
  'BMW',
  'GLA',
  'GLB',
  'GLC',
  'GLE',
  'GLS',
  'CLA',
  'CLS',
  'SLK',
  'AMG',
  'GTI',
  'TDI',
  'TSI',
  'CDI',
  'DSG',
])

/** Skróty pisane razem z numerem („nr12345”, „fv1234”). */
const GLUED_WORDS = new Set(['NR', 'FV', 'FA', 'TEL'])

/** Polska tablica: 1. litera to litera województwa (B, C, D, E, F, G, K, L, N, O, P, R, S, T, W, Z). */
const PL_REGION = /^[BCDEFGKLNOPRSTWZ]/

function plateCandidate(letters: string, rest: string): string | null {
  if (NEVER_PLATE.has(letters)) return null
  if (!PL_REGION.test(letters)) return null
  if (!/\d/.test(rest)) return null
  const plate = letters + rest
  if (plate.length < 6 || plate.length > 8) return null
  return plate
}

/**
 * Numer rejestracyjny w wiadomości. Najpierw szukamy numerów aut już zapisanych w firmie (także obcych tablic
 * i tablic indywidualnych), potem wzoru polskiej tablicy: 2–3 litery + 4–5 znaków z co najmniej jedną cyfrą,
 * razem albo ze spacją („WX12345”, „KR 1AB23”). Słowo przed liczbą pisane małymi literami („po 12345”) nie jest
 * tablicą, wielkimi („PO 12345”) – jest. Zwraca numer w zapisie normPlate albo null.
 */
export function findPlate(text: string, knownPlates: readonly string[] = []): string | null {
  const raw = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[łŁ]/g, 'L')
    .split(/[^A-Za-z0-9-]+/)
    .map(t => t.replace(/-/g, ''))
    .filter(Boolean)
  const tokens = raw.map(t => t.toUpperCase())
  // 1) znane numery firmy (najdłuższe najpierw): całe słowo albo 2–3 sąsiednie słowa
  const known = new Set(knownPlates.map(normPlate).filter(p => p.length >= 4))
  if (known.size) {
    for (let n = 3; n >= 1; n--) {
      for (let i = 0; i + n <= tokens.length; i++) {
        const joined = tokens.slice(i, i + n).join('')
        if (known.has(joined)) return joined
      }
    }
  }
  // 2) wzór polskiej tablicy
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    const lead = /^[A-Z]+/.exec(t)?.[0] ?? ''
    const single = /^([A-Z]{2,3})([0-9][0-9A-Z]{3,5}|[A-Z0-9]{4,5})$/.exec(t)
    if (single && !NEVER_PLATE.has(lead) && !GLUED_WORDS.has(lead)) {
      const p = plateCandidate(single[1], single[2])
      if (p) return p
    }
    const next = tokens[i + 1]
    if (/^[A-Z]{2,3}$/.test(t) && next && /^[0-9A-Z]{4,5}$/.test(next)) {
      if (WORDS_BEFORE_NUMBER.has(t) && raw[i] !== t) continue // „po 12345”, „грн 1200”
      if (NEVER_PLATE.has(/^[A-Z]+/.exec(next)?.[0] ?? '')) continue
      const p = plateCandidate(t, next)
      if (p) return p
    }
  }
  return null
}

/** Rodzaj usługi z tekstu (pierwsze pasujące słowo) albo null. */
export function kindFromText(text: string): EntryKind | null {
  const n = ` ${norm(text)} `
  for (const [k, re] of KIND_WORDS) if (re.test(n)) return k
  return null
}

/** Etap zdjęcia z podpisu: „przed”, „po”, „uszkodzenia”, „faktura/rachunek/paragon” albo null. */
export function stageFromText(text: string): Stage | null {
  const n = ` ${norm(text)} `
  if (/\b(faktur|rachun|paragon|fv)\w*/.test(n)) return 'document'
  if (/\b(uszkodz|rysy|rysa|odprysk|wgniec|stan przy przyjeciu|przyjeci)/.test(n)) return 'damage'
  if (/\bprzed\b/.test(n)) return 'before'
  if (/\b(po|efekt|gotowe|koniec|skonczone|zrobione)\b/.test(n)) return 'after'
  return null
}

/** Przebieg z tekstu: „przebieg 123 456”, „123456 km”, „123 tys km” → liczba km albo null. */
export function mileageFromText(text: string): number | null {
  const n = norm(text)
  const tys = /(\d{1,4}(?:[.,]\d)?)\s*tys\.?\s*km/.exec(n)
  if (tys) return Math.round(parseFloat(tys[1].replace(',', '.')) * 1000)
  const km = /(?:przebieg\s*:?\s*)(\d[\d\s.]{2,9}\d)|(\d[\d\s.]{2,9}\d)\s*km\b/.exec(n)
  const raw = km?.[1] ?? km?.[2]
  if (!raw) return null
  const v = parseInt(raw.replace(/[\s.]/g, ''), 10)
  return Number.isFinite(v) && v >= 0 && v <= 5_000_000 ? v : null
}

/** Pomoc / instrukcja dla pracownika. */
export function isHelpRequest(text: string): boolean {
  return /^(pomoc|help|instrukcja|\?|jak to dziala|co moge wyslac)\b/.test(norm(text))
}

/** Opis wpisu z wiadomości: bez numeru rejestracyjnego i słów etapu („przed”, „po”) na brzegach. */
export function describeFromText(text: string, plate: string | null): string | null {
  let s = text.replace(/\s+/g, ' ').trim()
  if (plate) {
    const re = new RegExp(plate.split('').join('[\\s-]?'), 'i')
    s = s.replace(re, ' ')
  }
  s = s
    .replace(/^\s*[,.:;-]?\s*(przed|po)\b[\s,.:;-]*/i, '')
    .replace(/[\s,.:;-]+(przed|po)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length >= 2 ? s.slice(0, 2000) : null
}

/** Data RRRR-MM-DD w strefie Polski. */
export function todayLocal(d = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: APP_TIME_ZONE }).format(d)
}

export function isDate(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
}

/** Pole tekstowe z formularza: przycięte, puste = null. */
export function str(v: unknown, max = 500): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return s ? s.slice(0, max) : null
}

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Wyszukiwanie na liście: numer (bez spacji), klient, telefon, marka, model. */
export function matchesQuery(fields: (string | null | undefined)[], q: string): boolean {
  const query = norm(q)
  if (!query) return true
  const plateQ = normPlate(q)
  const digitsQ = q.replace(/\D/g, '')
  return fields.some(f => {
    if (!f) return false
    if (norm(f).includes(query)) return true
    if (plateQ.length >= 2 && normPlate(f).includes(plateQ)) return true
    return digitsQ.length >= 3 && f.replace(/\D/g, '').includes(digitsQ)
  })
}

/** Termin: „po terminie” (przed dziś), „wkrótce” (do 30 dni), albo null. */
export function dueState(date: string | null, today: string): 'overdue' | 'soon' | null {
  if (!date) return null
  if (date < today) return 'overdue'
  const days = (Date.parse(date) - Date.parse(today)) / 86_400_000
  return days <= 30 ? 'soon' : null
}

/** Instrukcja dla pracownika na WhatsAppie. */
export function workerHelp(companyName: string): string {
  return (
    `🚗 Historia pojazdów – ${companyName}\n` +
    `• Zdjęcie auta z podpisem: numer rejestracyjny, usługa i „przed” albo „po”, np. „WX12345 mycie przed”.\n` +
    `• Kolejne zdjęcia bez podpisu (do 3 godzin) trafią do tego samego auta. Napisz „po”, a następne zdjęcia będą „po”.\n` +
    `• „uszkodzenia” = zdjęcia stanu auta przy przyjęciu, „faktura” albo „rachunek” = dokument do wpisu.\n` +
    `• Sam tekst, np. „WX12345 konserwacja podwozia, przebieg 123 000 km”, zapisuje usługę bez zdjęć.\n` +
    `Historię auta widzi firma w programie MiSK.`
  )
}

/** Zdjęcia firm demo nie leżą w magazynie, tylko w public/demo (zapis „demo:auto-po.svg”). */
export const DEMO_PHOTO_PREFIX = 'demo:'

/** Adres pliku demo dla zapisu „demo:…” albo null (zwykłe zdjęcie z magazynu). Tylko nazwy plików z public/demo. */
export function demoPhotoUrl(storagePath: string): string | null {
  if (!storagePath.startsWith(DEMO_PHOTO_PREFIX)) return null
  const file = storagePath.slice(DEMO_PHOTO_PREFIX.length)
  return /^(auto|vh)-[a-z0-9-]+\.svg$/.test(file) ? `/demo/${file}` : null
}
