/**
 * Odczyt opon ze zdjęcia (AI) – czyszczenie odpowiedzi modelu i zamiana na pola formularza.
 * Bez importów serwerowych: używane w API, w akcji WhatsApp i w przeglądarce.
 */
import { normalizeSearchText } from '@/lib/search-text'
import {
  CONDITIONS,
  RIMS,
  SEASONS,
  cleanTread,
  normPlate,
  phoneDigits,
  type Condition,
  type Rims,
  type Season,
} from './core'
import { T } from './texts'

export interface TireReading {
  is_tire: boolean
  season: Season | null
  quantity: number | null
  brand: string | null
  model: string | null
  size: string | null
  dot: string | null
  tread_mm: number[]
  condition: Condition | null
  damages: string | null
  rims: Rims | null
  rims_info: string | null
  tpms: boolean | null
  plate: string | null
  notes: string | null
}

export const EMPTY_READING: TireReading = {
  is_tire: false,
  season: null,
  quantity: null,
  brand: null,
  model: null,
  size: null,
  dot: null,
  tread_mm: [],
  condition: null,
  damages: null,
  rims: null,
  rims_info: null,
  tpms: null,
  plate: null,
  notes: null,
}

const text = (v: unknown, max = 120): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const s = String(v).replace(/\s+/g, ' ').trim()
  if (!s || /^(null|brak|none|unknown|n\/a|-|\?)$/i.test(s)) return null
  return s.slice(0, max)
}

const pick = <K extends string>(v: unknown, allowed: readonly K[]): K | null => {
  const s =
    typeof v === 'string'
      ? v
          .trim()
          .toLowerCase()
          .replace(/[\s-]+/g, '_')
      : ''
  return (allowed as readonly string[]).includes(s) ? (s as K) : null
}

/** Rozmiar w zapisie „205/55 R16 91H” (szerokość/profil R średnica + indeks nośności i prędkości). */
export function cleanSize(v: unknown): string | null {
  const s = text(v, 40)
  if (!s) return null
  const m =
    /(\d{3})\s*[/\\]\s*(\d{2})\s*Z?R?\s*F?\s*(\d{2}(?:[.,]5)?)\s*C?\s*(\d{2,3}(?:\/\d{2,3})?)?\s*([A-Z]{1,2})?/i.exec(
      s.replace(/[–—]/g, '-'),
    )
  if (!m) return s.toUpperCase()
  const load = m[4] && m[5] ? ` ${m[4]}${m[5].toUpperCase()}` : ''
  return `${m[1]}/${m[2]} R${m[3].replace(',', '.')}${load}`
}

/** DOT: ostatnie 4 cyfry (tydzień i rok produkcji, np. „2321”); pełny kod też przechodzi, gdy kończy się 4 cyframi. */
export function cleanDot(v: unknown): string | null {
  const s = text(v, 40)
  if (!s) return null
  const digits = s.replace(/\s+/g, '').match(/(\d{4})$/)
  if (!digits) return null
  const week = Number(digits[1].slice(0, 2))
  return week >= 1 && week <= 53 ? digits[1] : null
}

/** Odpowiedź modelu (JSON) → bezpieczny odczyt. Pole nieczytelne = null, nic nie zgadujemy. */
export function cleanReading(raw: unknown): TireReading {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_READING }
  const r = raw as Record<string, unknown>
  const qty = Number(r.quantity)
  const tpms = r.tpms === true || r.tpms === 'true' ? true : r.tpms === false || r.tpms === 'false' ? false : null
  const plate = normPlate(r.plate)
  const reading: TireReading = {
    is_tire: r.is_tire === true || r.is_tire === 'true',
    season: pick(r.season, SEASONS),
    quantity: Number.isInteger(qty) && qty >= 1 && qty <= 12 ? qty : null,
    brand: text(r.brand, 60),
    model: text(r.model, 80),
    size: cleanSize(r.size),
    dot: cleanDot(r.dot),
    tread_mm: cleanTread(r.tread_mm),
    condition: pick(r.condition, CONDITIONS),
    damages: text(r.damages, 500),
    rims: pick(r.rims, RIMS),
    rims_info: text(r.rims_info, 200),
    tpms,
    plate: plate.length >= 4 && plate.length <= 10 ? plate : null,
    notes: text(r.notes, 500),
  }
  // Model widzi opony, ale nie odpowiedział is_tire – uznajemy odczyt, gdy są dane opony
  if (!reading.is_tire && (reading.size || reading.brand || reading.dot)) reading.is_tire = true
  return reading
}

/** Łączy odczyty kilku zdjęć: pierwsze niepuste pole wygrywa, bieżnik i uszkodzenia się sumują. */
export function mergeReadings(list: TireReading[]): TireReading {
  const out: TireReading = { ...EMPTY_READING, tread_mm: [] }
  const damages: string[] = []
  for (const r of list) {
    if (!r.is_tire) continue
    out.is_tire = true
    for (const k of [
      'season',
      'quantity',
      'brand',
      'model',
      'size',
      'dot',
      'condition',
      'rims',
      'rims_info',
      'tpms',
      'plate',
      'notes',
    ] as const) {
      if (out[k] === null && r[k] !== null) (out as unknown as Record<string, unknown>)[k] = r[k]
    }
    out.tread_mm.push(...r.tread_mm)
    if (r.damages && !damages.includes(r.damages)) damages.push(r.damages)
    // gorszy stan wygrywa
    if (r.condition && out.condition && CONDITIONS.indexOf(r.condition) > CONDITIONS.indexOf(out.condition))
      out.condition = r.condition
  }
  out.tread_mm = out.tread_mm.slice(0, 12)
  out.damages = damages.length ? damages.join('; ').slice(0, 500) : null
  return out
}

/** Krótki opis do odpowiedzi na WhatsAppie i do listy szkiców. */
export function describeReading(r: TireReading): string {
  const parts = [
    r.season ? T.season[r.season] : null,
    r.quantity ? `${r.quantity} ${T.photo.pcs}` : null,
    [r.brand, r.model].filter(Boolean).join(' ') || null,
    r.size,
    r.dot ? `DOT ${r.dot}` : null,
    r.tread_mm.length ? `${T.photo.tread} ${r.tread_mm.map(n => String(n).replace('.', ',')).join('/')} mm` : null,
    r.rims && r.rims !== 'none' ? T.rims[r.rims] : null,
    r.condition ? T.condition[r.condition] : null,
    r.damages ? `${T.photo.damages}: ${r.damages}` : null,
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : T.photo.descUnknown
}

/** Pola formularza do uzupełnienia z odczytu (tylko te, które AI odczytała). */
export function readingPatch(r: TireReading): Record<string, unknown> {
  const p: Record<string, unknown> = {}
  if (r.season) p.season = r.season
  if (r.quantity) p.quantity = String(r.quantity)
  if (r.brand) p.brand = r.brand
  if (r.model) p.model = r.model
  if (r.size) p.size = r.size
  if (r.dot) p.dot = r.dot
  if (r.tread_mm.length) p.tread_mm = r.tread_mm.map(n => String(n).replace('.', ','))
  if (r.condition) p.condition = r.condition
  if (r.damages) p.damages = r.damages
  if (r.rims) {
    p.rims = r.rims
    p.with_rims = r.rims !== 'none'
  }
  if (r.rims_info) p.rims_info = r.rims_info
  if (r.tpms !== null) p.tpms = r.tpms
  return p
}

/** Polecenie dla modelu (język opisów = język wersji aplikacji). */
export function readingPrompt(caption?: string | null): string {
  return `Na zdjęciu (zdjęciach) są opony samochodowe albo koła przyjmowane do przechowalni opon w warsztacie.
Odczytaj napisy z boku opony i oceń, co widać. Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{"is_tire":true,"season":"winter|summer|all_season","quantity":4,"brand":"producent, np. Michelin","model":"model bieżnika, np. Alpin 6","size":"np. 205/55 R16 91H","dot":"ostatnie 4 cyfry DOT (tydzień i rok), np. 2321","tread_mm":[6.5,6.0],"condition":"new|good|fair|worn|damaged","damages":"uszkodzenia (pęknięcia, guzy, przecięcia, nierówne zużycie) albo null","rims":"none|steel|alloy","rims_info":"opis felg albo null","tpms":true,"plate":"numer rejestracyjny, jeśli widać na zdjęciu (np. kartka), albo null","notes":"inne uwagi albo null"}
Zasady: season z oznaczeń (płatek śniegu/3PMSF albo M+S i bieżnik zimowy = winter, „All Season”/„4 Seasons” = all_season, inaczej summer – gdy nie da się ocenić, null). quantity = liczba opon/kół widocznych albo podana w podpisie, inaczej null. tread_mm tylko gdy widać miernik głębokości bieżnika z odczytem, inaczej []. rims: none gdy same opony bez felg. tpms true tylko gdy widać czujnik/zawór TPMS, inaczej null.
Nie zgaduj: pole nieczytelne lub niewidoczne = null. Gdy na zdjęciu nie ma opon ani kół: {"is_tire":false}.
Opisy (damages, rims_info, notes) pisz ${T.photo.lang}, krótko.${caption ? `\nPodpis od pracownika: „${caption.slice(0, 300)}”` : ''}`
}

/** Numery rejestracyjne w podpisie zdjęcia (litery i cyfry, 4–9 znaków, np. „WX 12345”, „BA-123AB”). */
export function platesInText(text: string | null | undefined): string[] {
  const out = new Set<string>()
  const L = 'A-Z\\u00C0-\\u024F\\u0400-\\u04FF'
  const lettersOnly = new RegExp(`^[${L}]{1,3}$`)
  const plate = new RegExp(`^[${L}]{1,3}[${L}\\d]{2,7}$`)
  const tokens = String(text ?? '')
    .toUpperCase()
    .split(/[\s,;:()„”"'!?]+/)
    .filter(Boolean)
  for (let i = 0; i < tokens.length; i++) {
    const t = normPlate(tokens[i])
    const cand = lettersOnly.test(t) && tokens[i + 1] && /\d/.test(tokens[i + 1]) ? t + normPlate(tokens[i + 1]) : t
    // DOT 2321, R16 91H – oznaczenia opon, nie rejestracje
    if (/^DOT/.test(cand) || /^Z?R\d{2}/.test(cand)) continue
    if (cand.length >= 4 && cand.length <= 9 && /\d/.test(cand) && plate.test(cand)) {
      out.add(cand)
      if (cand !== t) i++
    }
  }
  return [...out]
}

export interface MatchCustomer {
  id: string
  name: string
  phone: string | null
}

/**
 * Klient do szkicu: rejestracja (ze zdjęcia albo z podpisu) → pojazd klienta; numer telefonu z podpisu;
 * nazwisko/nazwa z podpisu – tylko gdy pasuje dokładnie jeden klient.
 */
export function matchCustomer(
  caption: string | null | undefined,
  plate: string | null,
  customers: MatchCustomer[],
  vehicles: { customer_id: string; plate: string }[],
): { customerId: string | null; plate: string | null } {
  const plates = [...(plate ? [plate] : []), ...platesInText(caption)]
  for (const p of plates) {
    const v = vehicles.find(x => normPlate(x.plate) === p)
    if (v) return { customerId: v.customer_id, plate: normPlate(v.plate) }
  }
  const firstPlate = plates[0] ?? null
  const digits = String(caption ?? '').match(/\+?\d[\d\s-]{7,}\d/g) ?? []
  for (const d of digits) {
    const ph = phoneDigits(d)
    const c = ph ? customers.find(x => phoneDigits(x.phone) === ph) : null
    if (c) return { customerId: c.id, plate: firstPlate }
  }
  const hay = ` ${normalizeSearchText(caption ?? '')} `
  if (hay.trim()) {
    const full = customers.filter(c => {
      const n = normalizeSearchText(c.name)
      return n.length >= 3 && hay.includes(` ${n} `)
    })
    if (full.length === 1) return { customerId: full[0].id, plate: firstPlate }
    const bySurname = customers.filter(c => {
      const words = normalizeSearchText(c.name)
        .split(' ')
        .filter(w => w.length >= 4)
      return words.length > 0 && hay.includes(` ${words[words.length - 1]} `)
    })
    if (bySurname.length === 1) return { customerId: bySurname[0].id, plate: firstPlate }
  }
  return { customerId: null, plate: firstPlate }
}
