/**
 * Podpowiadanie polskich adresów (ulica, numer, kod pocztowy, miejscowość).
 *
 * Źródła (darmowe, bez kluczy, wołane z serwera, wysyłamy tylko wpisany fragment adresu):
 * - Photon (komoot, dane OpenStreetMap) – wyszukiwanie „w trakcie pisania”, literówki, kody pocztowe,
 * - GUGiK UUG (Państwowy Rejestr Granic / ewidencja adresów) – urzędowy kod pocztowy
 *   dla konkretnego numeru budynku („Miasto, Ulica Numer”).
 *
 * Tu są czyste funkcje (parsowanie, składanie, łączenie wyników) i dwa fetchery.
 */

export type AddressSuggestion = {
  /** np. „ul. Grójecka 127/5” albo „Wólka Kosowska 12” (wieś bez ulic) */
  line1: string
  street: string
  /** numer budynku z lokalem, np. „127/5” */
  number: string
  postalCode: string
  city: string
  /** pełny adres jednym ciągiem: „ul. Grójecka 127/5, 02-124 Warszawa” */
  full: string
  /** kod potwierdzony w urzędowej bazie adresów (GUGiK) dla tego numeru */
  verified: boolean
  /** województwo / powiat do rozróżnienia miejscowości o tej samej nazwie */
  region: string
}

export type ParsedQuery = {
  text: string
  postalCode: string
  number: string
  flat: string
}

const POSTAL_RE = /\b(\d{2})\s*-\s*(\d{3})\b|\b(\d{2})(\d{3})\b/

/** Wyciąga z wpisanego tekstu kod pocztowy, numer budynku i lokalu. */
export function parseQuery(raw: string): ParsedQuery {
  let text = (raw ?? '').replace(/\s+/g, ' ').trim()
  let postalCode = ''
  const pm = text.match(POSTAL_RE)
  if (pm) {
    postalCode = pm[1] ? `${pm[1]}-${pm[2]}` : `${pm[3]}-${pm[4]}`
    text = text.replace(pm[0], ' ')
  }
  let number = ''
  let flat = ''
  const fm = text.match(/\b(\d+[a-zA-Z]?)\s*(?:\/|\bm\.?\s*|\blok\.?\s*)\s*(\d+[a-zA-Z]?)\b/)
  if (fm) {
    number = fm[1].toUpperCase()
    flat = fm[2].toUpperCase()
    text = text.replace(fm[0], ' ')
  } else {
    const nums = [...text.matchAll(/(^|[\s,])(\d+[a-zA-Z]?)(?=$|[\s,])/g)]
    const last = nums[nums.length - 1]
    if (last) {
      number = last[2].toUpperCase()
      const at = (last.index ?? 0) + last[1].length
      text = text.slice(0, at) + text.slice(at + last[2].length)
    }
  }
  text = text
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*,+/g, ',')
    .replace(/^[\s,]+|[\s,]+$/g, '')
  return { text, postalCode, number, flat }
}

const NO_UL_PREFIX =
  /^(ul\.|ulica|al\.|aleja|aleje|pl\.|plac|os\.|osiedle|rondo|bulwar|skwer|rynek|park|wybrzeże|wyb\.|droga|trakt|szosa|ścieżka|pasaż|zaułek|bulw\.)\s/i

/** Nazwa ulicy w postaci do adresu: „ulica Grójecka” → „ul. Grójecka”, „Aleje Jerozolimskie” bez zmian. */
export function streetLabel(street: string): string {
  const s = cleanStreet(street)
  if (!s) return ''
  return NO_UL_PREFIX.test(s + ' ') ? s : `ul. ${s}`
}

/** Usuwa przedrostek „ulica”/„ul.” (GUGiK zwraca „ulica Grójecka”). */
export function cleanStreet(street: string | null | undefined): string {
  return (street ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(ulica|ul\.)\s+/i, '')
}

export function buildSuggestion(p: {
  street?: string | null
  number?: string | null
  flat?: string | null
  postalCode?: string | null
  city?: string | null
  region?: string | null
  verified?: boolean
}): AddressSuggestion {
  const street = cleanStreet(p.street)
  const city = (p.city ?? '').trim()
  const number = [p.number, p.flat].filter(Boolean).join('/')
  const postalCode = (p.postalCode ?? '').trim()
  const line1 = street
    ? [streetLabel(street), number].filter(Boolean).join(' ')
    : [city, number].filter(Boolean).join(' ')
  const tail = [postalCode, city].filter(Boolean).join(' ')
  const full = street || number ? [line1, tail].filter(Boolean).join(', ') : tail
  return { line1, street, number, postalCode, city, full, verified: !!p.verified, region: (p.region ?? '').trim() }
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]/g, '')

// Photon (OpenStreetMap)

type PhotonFeature = {
  properties?: {
    type?: string
    name?: string
    street?: string
    housenumber?: string
    postcode?: string
    city?: string
    locality?: string
    district?: string
    county?: string
    state?: string
    countrycode?: string
  }
}

/** Zamienia wyniki Photona na podpowiedzi (bez łączenia i bez numeru wpisanego przez użytkownika). */
export function photonToSuggestions(features: PhotonFeature[]): AddressSuggestion[] {
  const out: AddressSuggestion[] = []
  for (const f of features ?? []) {
    const p = f.properties ?? {}
    if (p.countrycode && p.countrycode.toUpperCase() !== 'UA') continue
    const type = p.type ?? ''
    const region = [p.county, (p.state ?? '').replace(/^województwo\s+/i, 'woj. ')].filter(Boolean).join(', ')
    if (type === 'house') {
      const city = p.city || p.locality || p.district || ''
      if (!p.housenumber || !city) continue
      out.push(buildSuggestion({ street: p.street, number: p.housenumber, postalCode: p.postcode, city, region }))
    } else if (type === 'street') {
      const city = p.city || p.locality || p.district || ''
      if (!p.name || !city) continue
      out.push(buildSuggestion({ street: p.name, postalCode: p.postcode, city, region }))
    } else if (type === 'city' || type === 'locality' || type === 'district') {
      // „district” w Photonie to często wieś w gminie (city = nazwa gminy) – bierzemy samą nazwę
      if (!p.name) continue
      out.push(
        buildSuggestion({
          city: p.name,
          postalCode: p.postcode,
          region: [p.city !== p.name ? p.city : '', region].filter(Boolean).join(', '),
        }),
      )
    } else if (type === 'other' && p.name && /^\d{2}-\d{3}$/.test(p.name)) {
      // sam kod pocztowy
      out.push(buildSuggestion({ postalCode: p.name, city: p.city || p.locality || '', region }))
    }
  }
  return out
}

/**
 * Dokleja numer (i lokal) wpisany przez użytkownika do podpowiedzi bez numeru,
 * odrzuca budynki o innym numerze, gdy numer był wpisany, i usuwa powtórki.
 */
export function applyQuery(list: AddressSuggestion[], q: ParsedQuery): AddressSuggestion[] {
  const out: AddressSuggestion[] = []
  const seen = new Set<string>()
  for (const s of list) {
    let next = s
    if (q.number) {
      if (s.number) {
        const base = s.number.split('/')[0].toUpperCase()
        if (base !== q.number) continue
        if (q.flat) next = buildSuggestion({ ...s, number: base, flat: q.flat, region: s.region, verified: s.verified })
      } else if (s.street || s.city) {
        // ulica albo wieś bez numeru: numer od użytkownika; kod ulicy mógł dotyczyć innego odcinka
        next = buildSuggestion({
          street: s.street,
          number: q.number,
          flat: q.flat,
          postalCode: s.street ? s.postalCode : s.postalCode,
          city: s.city,
          region: s.region,
        })
      }
    }
    if (q.postalCode && next.postalCode && next.postalCode !== q.postalCode && !q.text) continue
    // ten sam adres z innym kodem (np. kilka odcinków ulicy) – zostaje pierwszy, kod poprawi GUGiK
    const key =
      norm(`${next.street}|${next.number}|${next.city}`) + (next.street || next.number ? '' : `|${next.postalCode}`)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(next)
  }
  // wpisany kod pocztowy: najpierw zgodne
  if (q.postalCode) out.sort((a, b) => Number(b.postalCode === q.postalCode) - Number(a.postalCode === q.postalCode))
  return out
}

export const PHOTON_URL = 'https://photon.komoot.io/api/'
export const UUG_URL = 'https://services.gugik.gov.pl/uug/'
const UA = 'MiSK-adresy/1.0 (podpowiadanie adresow w formularzu)'

async function getJson(url: string, timeoutMs: number): Promise<unknown> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      cache: 'no-store',
    })
    if (!r.ok) return null
    const text = await r.text()
    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

export async function fetchPhoton(query: string, limit = 10): Promise<AddressSuggestion[]> {
  const url = `${PHOTON_URL}?${new URLSearchParams({ q: query, limit: String(limit), lang: 'default', countrycode: 'pl' })}`
  const j = (await getJson(url, 4000)) as { features?: PhotonFeature[] } | null
  return photonToSuggestions(j?.features ?? [])
}

type UugAddress = { city?: string; street?: string | null; number?: string; code?: string | null }

/** Urzędowy kod pocztowy dla „Miasto, Ulica Numer” z GUGiK; null, gdy nie ma dokładnego trafienia. */
export async function fetchUugCode(s: { city: string; street: string; number: string }): Promise<string | null> {
  const base = s.number.split('/')[0]
  if (!s.city || !base) return null
  const address = s.street ? `${s.city}, ${s.street} ${base}` : `${s.city} ${base}`
  const j = (await getJson(`${UUG_URL}?${new URLSearchParams({ request: 'GetAddress', address })}`, 3500)) as {
    results?: Record<string, UugAddress> | null
  } | null
  return pickUugCode(j?.results, s)
}

export function pickUugCode(
  results: Record<string, UugAddress> | null | undefined,
  s: { city: string; street: string; number: string },
): string | null {
  const base = norm(s.number.split('/')[0])
  for (const r of Object.values(results ?? {})) {
    if (!r?.code || !/^\d{2}-\d{3}$/.test(r.code)) continue
    if (norm(r.number ?? '') !== base) continue
    if (norm(r.city ?? '') !== norm(s.city)) continue
    if (norm(cleanStreet(r.street)) !== norm(s.street)) continue
    return r.code
  }
  return null
}

/** Pełne wyszukiwanie: Photon + sprawdzenie kodu w GUGiK dla kilku pierwszych adresów z numerem. */
export async function suggestAddresses(raw: string, max = 6): Promise<AddressSuggestion[]> {
  const q = parseQuery(raw)
  const photonQuery = [q.text, q.number, q.postalCode].filter(Boolean).join(' ').trim()
  if (photonQuery.replace(/[^\p{L}\d]/gu, '').length < 3) return []
  let list = applyQuery(await fetchPhoton(photonQuery), q)
  // bez wyników z numerem? spróbuj bez niego (np. nowy budynek, którego nie ma w OSM)
  if (!list.length && q.number && q.text) list = applyQuery(await fetchPhoton(q.text), q)
  list = list.slice(0, max)
  const checked = await Promise.all(
    list.map(async (s, i) => {
      if (i >= 3 || !s.number || !s.city) return s
      const code = await fetchUugCode(s)
      if (!code) return s
      return buildSuggestion({
        ...s,
        number: s.number.split('/')[0],
        flat: s.number.split('/')[1],
        postalCode: code,
        verified: true,
      })
    }),
  )
  // po poprawce kodów te same adresy mogą się powtórzyć
  const seen = new Set<string>()
  return checked.filter(s => {
    const k = norm(s.full)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}
