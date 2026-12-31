import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizePkd } from '@/lib/tax-forms'
import { safeErrorText } from '@/lib/security/safe-error'
import { WL_API } from '@/lib/registry/wl-api'
import { ceidgErrorText, ceidgToken } from '@/lib/registry/ceidg-token'
import { todayInCountry } from '@/lib/today'

/**
 * Kody PKD firmy z rejestrów:
 * - CEIDG (JDG, wspólnicy s.c.): API v3 dane.biznes.gov.pl, szczegóły firmy (pkd, pkdGlowny); wymaga CEIDG_API_TOKEN,
 * - KRS (spółki): publiczne API api-krs.ms.gov.pl (odpis aktualny, dział 3 – przedmiot działalności).
 *   Numer KRS bierzemy z firmy, a gdy go brak – z Białej listy VAT (wykazpodatnikowvat.mf.gov.pl).
 */

export interface PkdCode {
  code: string
  name: string | null
  main: boolean
  source: 'CEIDG' | 'KRS' | 'manual'
}

export interface PkdFetchResult {
  codes: PkdCode[]
  source: 'CEIDG' | 'KRS' | null
  krs: string | null
  error: string | null
  /** CEIDG odrzucił klucz API (401/403) – trzeba odnowić CEIDG_API_TOKEN */
  ceidgKeyRejected?: boolean
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

/** Kod z dowolnego zapisu CEIDG: "4333Z", "43.33.Z", { kod: "4333Z", nazwa: "…" } */
function ceidgEntry(v: unknown): { code: string; name: string | null } | null {
  if (typeof v === 'string') {
    const code = normalizePkd(v)
    return code ? { code, name: null } : null
  }
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    const code = normalizePkd(str(o.kod) ?? str(o.kodPkd) ?? str(o.code) ?? '')
    return code ? { code, name: str(o.nazwa) ?? str(o.opis) ?? str(o.name) } : null
  }
  return null
}

export function parseCeidgPkd(firma: Record<string, unknown>): PkdCode[] {
  const main = ceidgEntry(firma.pkdGlowny ?? firma.pkdPrzewazajace)
  const list = Array.isArray(firma.pkd) ? firma.pkd : []
  const out = new Map<string, PkdCode>()
  if (main) out.set(main.code, { ...main, main: true, source: 'CEIDG' })
  for (const raw of list) {
    const e = ceidgEntry(raw)
    if (!e) continue
    const prev = out.get(e.code)
    out.set(e.code, { code: e.code, name: prev?.name ?? e.name, main: prev?.main ?? false, source: 'CEIDG' })
  }
  return [...out.values()]
}

export async function fetchCeidgPkd(
  nip: string,
): Promise<{ codes: PkdCode[]; error: string | null; keyRejected?: boolean }> {
  const token = ceidgToken()
  if (!token) return { codes: [], error: 'Brak klucza CEIDG (CEIDG_API_TOKEN)' }
  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
  try {
    const res = await fetch(`https://dane.biznes.gov.pl/api/ceidg/v3/firmy?nip=${nip}`, {
      headers,
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status === 404 || res.status === 204) return { codes: [], error: null }
    if (!res.ok) {
      if (res.status === 401 || res.status === 403)
        console.error(`[pkd] CEIDG odrzucił klucz (HTTP ${res.status}) – odnów CEIDG_API_TOKEN w Vercel`)
      return { codes: [], error: ceidgErrorText(res.status), keyRejected: res.status === 401 || res.status === 403 }
    }
    const data = (await res.json()) as { firmy?: Record<string, unknown>[] }
    // Aktywny wpis przed wykreślonymi
    const firmy = (data.firmy ?? []).sort(
      (a, b) =>
        Number(String(b.status ?? '').toUpperCase() === 'AKTYWNY') -
        Number(String(a.status ?? '').toUpperCase() === 'AKTYWNY'),
    )
    const firma = firmy[0]
    if (!firma) return { codes: [], error: null }
    let codes = parseCeidgPkd(firma)
    // Lista firm zwykle nie ma PKD – pobieramy szczegóły
    if (codes.length === 0 && typeof firma.link === 'string') {
      const d = await fetch(firma.link, { headers, signal: AbortSignal.timeout(10_000) })
      if (d.ok) {
        const det = (await d.json()) as Record<string, unknown>
        const f = Array.isArray(det.firma) ? (det.firma[0] as Record<string, unknown>) : det
        codes = parseCeidgPkd(f ?? {})
      }
    }
    return { codes, error: null }
  } catch (e) {
    return { codes: [], error: `CEIDG niedostępny (${e instanceof Error ? e.message : 'błąd'})` }
  }
}

type KrsActivity = { opis?: string; kodDzial?: string; kodKlasa?: string; kodPodklasa?: string }

export function parseKrsPkd(odpis: unknown): PkdCode[] {
  const p = (odpis as { odpis?: { dane?: { dzial3?: { przedmiotDzialalnosci?: Record<string, unknown> } } } })?.odpis
    ?.dane?.dzial3?.przedmiotDzialalnosci
  if (!p) return []
  const out = new Map<string, PkdCode>()
  const add = (list: unknown, main: boolean) => {
    if (!Array.isArray(list)) return
    for (const a of list as KrsActivity[]) {
      const code = normalizePkd(`${a.kodDzial ?? ''}${a.kodKlasa ?? ''}${a.kodPodklasa ?? ''}`)
      if (!code) continue
      const prev = out.get(code)
      out.set(code, { code, name: str(a.opis) ?? prev?.name ?? null, main: main || !!prev?.main, source: 'KRS' })
    }
  }
  add(p.przedmiotPrzewazajacejDzialalnosci, true)
  add(p.przedmiotPozostalejDzialalnosci, false)
  return [...out.values()]
}

export async function fetchKrsPkd(krs: string): Promise<{ codes: PkdCode[]; error: string | null }> {
  const num = krs.replace(/\D/g, '').padStart(10, '0')
  try {
    const res = await fetch(`https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/${num}?rejestr=P&format=json`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    })
    if (res.status === 404) return { codes: [], error: 'Nie znaleziono firmy w KRS' }
    if (!res.ok) return { codes: [], error: `KRS odpowiedział błędem ${res.status}` }
    const text = await res.text()
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      return { codes: [], error: `KRS zwrócił nieprawidłową odpowiedź: ${text.slice(0, 120)}` }
    }
    const codes = parseKrsPkd(json)
    if (!codes.length) {
      const keys = Object.keys(
        ((json as { odpis?: { dane?: { dzial3?: object } } })?.odpis?.dane?.dzial3 ?? {}) as object,
      )
      return { codes, error: `Brak PKD w odpisie KRS (dział 3: ${keys.join(', ') || 'brak'})` }
    }
    return { codes, error: null }
  } catch (e) {
    return { codes: [], error: `KRS niedostępny (${e instanceof Error ? e.message : 'błąd'})` }
  }
}

/** Numer KRS z Białej listy VAT, gdy firma go nie ma. */
export async function fetchKrsNumber(nip: string): Promise<string | null> {
  try {
    const date = todayInCountry()
    const res = await fetch(`${WL_API}/api/search/nip/${nip}?date=${date}`, {
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) return null
    const d = (await res.json()) as { result?: { subject?: { krs?: string | null } } }
    return str(d.result?.subject?.krs ?? null)
  } catch {
    return null
  }
}

const KRS_FORMS = [
  'spolka_jawna',
  'spolka_partnerska',
  'spolka_komandytowa',
  'spolka_komandytowo_akcyjna',
  'spolka_zoo',
  'spolka_akcyjna',
  'prosta_spolka_akcyjna',
]

/** PKD firmy: spółki z KRS, JDG z CEIDG; gdy forma nieznana – najpierw KRS (jeśli jest numer), potem CEIDG. */
export async function fetchCompanyPkd(c: {
  nip: string | null
  krs: string | null
  legal_form: string | null
}): Promise<PkdFetchResult> {
  const nip = (c.nip ?? '').replace(/\D/g, '')
  const errors: string[] = []
  let krs = str(c.krs)
  let ceidgKeyRejected = false
  const preferKrs = !!krs || (c.legal_form ? KRS_FORMS.includes(c.legal_form) : false)
  if (preferKrs) {
    if (!krs && nip.length === 10) krs = await fetchKrsNumber(nip)
    if (krs) {
      const r = await fetchKrsPkd(krs)
      if (r.codes.length) return { codes: r.codes, source: 'KRS', krs, error: null }
      if (r.error) errors.push(r.error)
    } else {
      errors.push('Brak numeru KRS')
    }
  }
  if (
    nip.length === 10 &&
    c.legal_form !== 'spolka_zoo' &&
    c.legal_form !== 'spolka_akcyjna' &&
    c.legal_form !== 'prosta_spolka_akcyjna'
  ) {
    const r = await fetchCeidgPkd(nip)
    if (r.codes.length) return { codes: r.codes, source: 'CEIDG', krs, error: null }
    if (r.error) errors.push(r.error)
    ceidgKeyRejected = !!r.keyRejected
  }
  return {
    codes: [],
    source: null,
    krs,
    error: errors.join('; ') || 'Rejestr nie zwrócił kodów PKD',
    ceidgKeyRejected,
  }
}

/**
 * Pobiera PKD z rejestru i zapisuje w firmie: lista kodów, źródło, data; główne PKD uzupełniane z rejestru,
 * brakujący numer KRS dopisywany. Nigdy nie rzuca.
 */
export async function refreshCompanyPkd(companyId: string): Promise<PkdFetchResult & { saved: boolean }> {
  const supabase = createServiceRoleClient()
  const { data: c } = await supabase
    .from('companies')
    .select('id, nip, krs, legal_form, pkd_main')
    .eq('id', companyId)
    .maybeSingle()
  if (!c) return { codes: [], source: null, krs: null, error: 'Nie znaleziono firmy', saved: false }
  const r = await fetchCompanyPkd({ nip: c.nip, krs: c.krs, legal_form: c.legal_form })
  if (!r.codes.length) return { ...r, saved: false }
  const main = r.codes.find(x => x.main)?.code ?? null
  const update: Record<string, unknown> = {
    pkd_codes: r.codes,
    pkd_source: r.source,
    pkd_updated_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
  if (main) update.pkd_main = main
  if (r.krs && !c.krs) update.krs = r.krs
  const { error } = await supabase.from('companies').update(update).eq('id', companyId)
  if (error) return { ...r, error: safeErrorText(error.message), saved: false }
  return { ...r, saved: true }
}
