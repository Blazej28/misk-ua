/**
 * Polisa ↔ auto: numer rejestracyjny i VIN wynikają z polisy, więc auto przypisujemy automatycznie.
 * Czyste funkcje (bez bazy) — odczyt danych auta z tekstu polisy i dopasowanie do kartoteki Pojazdy.
 */
import { formatRegistration, normalizeRegistration } from './core'

export interface ParsedPolicyVehicle {
  registration: string | null
  vin: string | null
  make: string | null
  model: string | null
  production_year: number | null
}

export interface MatchVehicle {
  id: string
  registration: string
  vin: string | null
  make?: string | null
  model?: string | null
  archived_at?: string | null
}

export type PolicyVehicleMatch =
  /** Auto z polisy jest w kartotece — przypisane na stałe. */
  | { kind: 'matched'; vehicleId: string; by: 'vin' | 'registration'; parsed: ParsedPolicyVehicle }
  /** Polisa pasuje do kilku aut — trzeba wybrać jedno z nich. */
  | { kind: 'ambiguous'; candidateIds: string[]; parsed: ParsedPolicyVehicle }
  /** Polisa wskazuje auto, którego nie ma w kartotece — można je dodać z polisy. */
  | { kind: 'missing'; parsed: ParsedPolicyVehicle }
  /** Polisa komunikacyjna bez danych auta — wybór ręczny. */
  | { kind: 'manual' }
  /** Polisa nie dotyczy pojazdu (np. OC firmy). */
  | { kind: 'not_applicable' }

export const VEHICLE_POLICY_TYPES = ['oc_auto', 'ac_auto'] as const

const VIN_RE = /(?<![A-Z0-9])([A-HJ-NPR-Z0-9]{17})(?![A-Z0-9])/
const REG_RE = /\b(?:nr|numer)\.?\s*rej(?:estr\p{L}*)?\.?\s*[:-]?\s*([A-Z]{1,3})[\s-]?([A-Z0-9]{3,6})(?![A-Z0-9])/iu
const YEAR_RE = /\brok\s+produkcji\s*[:-]?\s*((?:19|20)\d{2})\b/i
const MAKE_RE =
  /\b(?:pojazd|samoch[oó]d|auto)\s*(?:marki\s+)?[:-]?\s*([^,;()]+?)(?=\s*[,;(]|\s+nr\.?\s+rej|\s+numer\s+rej|\s+VIN\b|$)/i
const KIND_WORDS = /^(?:osobowy|osobowe|ciężarowy|ciezarowy|dostawczy|mechaniczny|mechanicznych|marki)\s+/i

/** Numer rejestracyjny, VIN, marka, model i rok produkcji odczytane z tekstu polisy („Dotyczy: Pojazd …, nr rej. …, VIN …”). */
export function parsePolicyVehicle(text: string | null | undefined): ParsedPolicyVehicle {
  const t = (text ?? '').replace(/\s+/g, ' ').trim()
  const out: ParsedPolicyVehicle = { registration: null, vin: null, make: null, model: null, production_year: null }
  if (!t) return out
  const vin = VIN_RE.exec(t.toUpperCase())?.[1]
  if (vin && /\d/.test(vin) && /[A-Z]/.test(vin)) out.vin = vin
  const reg = REG_RE.exec(t)
  if (reg && /\d/.test(reg[2])) out.registration = formatRegistration(reg[1] + reg[2])
  const year = YEAR_RE.exec(t)?.[1]
  if (year) out.production_year = Number(year)
  let name = MAKE_RE.exec(t)?.[1]?.trim() ?? ''
  while (KIND_WORDS.test(name)) name = name.replace(KIND_WORDS, '')
  // „Pojazd: nr rej. …” albo same słowa ogólne — bez marki
  if (name && /[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]{2}/.test(name) && !/^(?:nr|numer|vin)\b/i.test(name)) {
    const [make, ...rest] = name.split(' ')
    out.make = make.slice(0, 100)
    out.model = rest.join(' ').slice(0, 100) || null
  }
  return out
}

/** Czy z polisy da się ustalić konkretne auto (numer rejestracyjny albo VIN). */
export const hasVehicleData = (p: ParsedPolicyVehicle) => Boolean(p.registration || p.vin)

/** Aktywne auta mają pierwszeństwo przed zarchiwizowanymi (np. sprzedane auto i nowe z tym samym numerem). */
function preferActive<T extends MatchVehicle>(hits: T[]): T[] {
  const active = hits.filter(v => !v.archived_at)
  return active.length ? active : hits
}

/** Auta, których numer rejestracyjny występuje w tekście (bez krótszych numerów zawartych w dłuższych). */
function registrationsInText<T extends MatchVehicle>(text: string, vehicles: T[]): T[] {
  const hay = normalizeRegistration(text)
  if (!hay) return []
  const hits = vehicles.filter(v => {
    const r = normalizeRegistration(v.registration)
    return r.length >= 4 && hay.includes(r)
  })
  return hits.filter(
    v =>
      !hits.some(
        o =>
          o !== v &&
          normalizeRegistration(o.registration).length > normalizeRegistration(v.registration).length &&
          normalizeRegistration(o.registration).includes(normalizeRegistration(v.registration)),
      ),
  )
}

export interface PolicyForMatch {
  policy_type?: string | null
  insured_object?: string | null
  notes?: string | null
  vehicle_id?: string | null
}

/** Dopasowanie polisy do auta z kartoteki: najpierw VIN, potem numer rejestracyjny. */
export function matchPolicyVehicle(policy: PolicyForMatch, vehicles: MatchVehicle[]): PolicyVehicleMatch {
  // Przedmiot ubezpieczenia jest najważniejszy; notatki tylko, gdy w nim nic nie ma
  let source = policy.insured_object ?? ''
  let parsed = parsePolicyVehicle(source)
  if (!hasVehicleData(parsed) && policy.notes) {
    const fromNotes = parsePolicyVehicle(policy.notes)
    if (hasVehicleData(fromNotes)) {
      parsed = fromNotes
      source = policy.notes
    } else if (!registrationsInText(source, vehicles).length) source = `${source} ${policy.notes}`
  }

  if (parsed.vin) {
    const byVin = preferActive(vehicles.filter(v => v.vin && normalizeRegistration(v.vin) === parsed.vin))
    if (byVin.length === 1) return { kind: 'matched', vehicleId: byVin[0].id, by: 'vin', parsed }
    if (byVin.length > 1) return { kind: 'ambiguous', candidateIds: byVin.map(v => v.id), parsed }
  }
  const reg = parsed.registration ? normalizeRegistration(parsed.registration) : null
  const byReg = preferActive(
    reg ? vehicles.filter(v => normalizeRegistration(v.registration) === reg) : registrationsInText(source, vehicles),
  )
  // Auto o tym numerze, ale z innym VIN-em — to nie to auto
  const consistent = parsed.vin ? byReg.filter(v => !v.vin || normalizeRegistration(v.vin) === parsed.vin) : byReg
  if (consistent.length === 1) return { kind: 'matched', vehicleId: consistent[0].id, by: 'registration', parsed }
  if (consistent.length > 1) return { kind: 'ambiguous', candidateIds: consistent.map(v => v.id), parsed }
  if (hasVehicleData(parsed)) return { kind: 'missing', parsed }
  if ((VEHICLE_POLICY_TYPES as readonly string[]).includes(policy.policy_type ?? '') || policy.vehicle_id)
    return { kind: 'manual' }
  return { kind: 'not_applicable' }
}

/**
 * Auto, które polisa powinna mieć w bazie.
 * `requested` — wybór użytkownika (undefined = brak wyboru). Wybór jest dozwolony tylko przy polisie bez danych auta
 * albo spośród kilku pasujących aut; w pozostałych przypadkach auto wynika z polisy.
 */
export function resolvePolicyVehicleId(
  match: PolicyVehicleMatch,
  current: string | null | undefined,
  requested?: string | null,
): { vehicleId: string | null; error?: string } {
  const cur = current ?? null
  switch (match.kind) {
    case 'matched':
      if (requested !== undefined && requested !== match.vehicleId)
        return {
          vehicleId: match.vehicleId,
          error: 'Auto wynika z polisy (numer rejestracyjny / VIN) — nie można go zmienić',
        }
      return { vehicleId: match.vehicleId }
    case 'missing':
      if (requested !== undefined && requested !== null)
        return { vehicleId: null, error: 'Auta z polisy nie ma w Pojazdach — dodaj je z polisy' }
      return { vehicleId: null }
    case 'ambiguous': {
      const pick = requested !== undefined ? requested : cur
      if (pick === null) return { vehicleId: null }
      if (match.candidateIds.includes(pick)) return { vehicleId: pick }
      if (requested !== undefined) return { vehicleId: null, error: 'Wybierz jedno z aut pasujących do polisy' }
      return { vehicleId: null }
    }
    case 'manual':
      return { vehicleId: requested !== undefined ? requested : cur }
    case 'not_applicable':
      if (requested) return { vehicleId: null, error: 'Ta polisa nie dotyczy pojazdu' }
      return { vehicleId: null }
  }
}
