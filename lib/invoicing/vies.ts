/**
 * Weryfikacja numeru VAT UE w VIES (Komisja Europejska, REST API check-vat-number).
 * Z numerem VAT sprzedawcy (requester) VIES zwraca numer konsultacji (requestIdentifier) –
 * dowód sprawdzenia nabywcy przy WDT / usługach dla firm z UE. Wywoływać po stronie serwera.
 */

import { FT_UI } from './foreign-trade-country'
import { viesPrefix } from './foreign-trade'

export const VIES_URL = 'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number'

export interface ViesResult {
  status: 'valid' | 'invalid' | 'unavailable'
  countryCode: string
  vatNumber: string
  name: string | null
  address: string | null
  /** Numer konsultacji (tylko gdy podano numer VAT sprzedawcy) */
  requestId: string | null
  checkedAt: string
  /** Komunikat VIES przy niedostępności (np. MS_UNAVAILABLE) */
  error: string | null
}

/** Rozdziela numer VAT UE na kod kraju i numer (np. „DE 811 569 869” → DE, 811569869). */
export function splitVatNumber(
  country: string | null | undefined,
  number: string | null | undefined,
): { cc: string; num: string } | null {
  let num = String(number ?? '')
    .toUpperCase()
    .replace(/[\s.\-]/g, '')
  let cc = viesPrefix(country)
  const m = /^([A-Z]{2})(.+)$/.exec(num)
  if (m && (!cc || m[1] === cc || (m[1] === 'EL' && cc === 'EL'))) {
    cc = m[1] === 'GR' ? 'EL' : m[1]
    num = m[2]
  }
  if (!/^[A-Z]{2}$/.test(cc) || !/^[0-9A-Z+*]{2,14}$/.test(num)) return null
  return { cc, num }
}

const clean = (v: unknown) => {
  const s = typeof v === 'string' ? v.replace(/\s*\n\s*/g, ', ').trim() : ''
  return s && s !== '---' ? s : null
}

/** Odpowiedź VIES → wynik (osobno, żeby dało się przetestować bez sieci). */
export function parseViesResponse(
  json: Record<string, unknown>,
  cc: string,
  num: string,
  now = new Date(),
): ViesResult {
  // Przeciążenie rejestru przychodzi czasem w zwykłej odpowiedzi (HTTP 200) jako lista errorWrappers
  const wrapped = Array.isArray(json.errorWrappers)
    ? String((json.errorWrappers[0] as { error?: string } | undefined)?.error ?? 'UNKNOWN')
    : null
  const userError = typeof json.userError === 'string' && json.userError ? json.userError : wrapped
  const valid = json.valid === true || json.isValid === true
  // „Nieważny” tylko przy wyraźnej odpowiedzi rejestru; wszystko inne = nie wiadomo
  const refused = userError
    ? userError === 'INVALID' || userError === 'INVALID_INPUT'
    : json.valid === false || json.isValid === false
  const unavailable = !valid && !refused
  return {
    status: valid ? 'valid' : unavailable ? 'unavailable' : 'invalid',
    countryCode: cc,
    vatNumber: num,
    name: clean(json.name ?? json.traderName),
    address: clean(json.address ?? json.traderAddress),
    requestId: typeof json.requestIdentifier === 'string' && json.requestIdentifier ? json.requestIdentifier : null,
    checkedAt: now.toISOString(),
    error: unavailable ? (userError ?? 'NO_ANSWER') : null,
  }
}

/** Sprawdza numer w VIES. requester = numer VAT sprzedawcy (kraj + numer) do numeru konsultacji. */
export async function checkVies(
  country: string | null | undefined,
  number: string | null | undefined,
  requester?: { country: string; number: string } | null,
): Promise<ViesResult> {
  const p = splitVatNumber(country, number)
  if (!p) throw new Error(FT_UI.errVatId)
  const body: Record<string, string> = { countryCode: p.cc, vatNumber: p.num }
  const r = requester ? splitVatNumber(requester.country, requester.number) : null
  if (r) {
    body.requesterMemberStateCode = r.cc
    body.requesterNumber = r.num
  }
  try {
    const res = await fetch(VIES_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok && json.valid === undefined) {
      const err = Array.isArray(json.errorWrappers)
        ? String((json.errorWrappers[0] as { error?: string })?.error ?? res.status)
        : `HTTP ${res.status}`
      return {
        ...parseViesResponse({ userError: err }, p.cc, p.num),
        status: err === 'INVALID_INPUT' ? 'invalid' : 'unavailable',
        error: err,
      }
    }
    return parseViesResponse(json, p.cc, p.num)
  } catch (e) {
    return { ...parseViesResponse({}, p.cc, p.num), status: 'unavailable', error: (e as Error).message }
  }
}
