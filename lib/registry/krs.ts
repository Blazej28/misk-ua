import { parseKrsPkd, type PkdCode } from '@/lib/registry/pkd'
import { guessLegalForm, type LegalForm } from '@/lib/tax-forms'
import { APP_LOCALE } from '@/lib/country'

/**
 * Otwarte API Krajowego Rejestru Sądowego (api-krs.ms.gov.pl, Ministerstwo Sprawiedliwości) – bez klucza i opłat.
 *  - odpis aktualny: dane spółki do formularzy (nazwa, adres, NIP, REGON, forma prawna, PKD), reprezentacja
 *    (organ, sposób reprezentacji, funkcje członków zarządu, prokura), kapitał zakładowy, likwidacja / upadłość,
 *  - biuletyn dzienny: numery KRS podmiotów, w których danego dnia był wpis (cron „Zmiany w KRS u klientów”).
 * API maskuje imiona, nazwiska i PESEL osób (np. „A*** B*****”), więc zapisujemy tylko funkcje, nie osoby.
 */

export const KRS_API = 'https://api-krs.ms.gov.pl/api/krs'
export const KRS_SEARCH_URL = 'https://wyszukiwarka-krs.ms.gov.pl'

type Dict = Record<string, unknown>

export interface KrsBoardMember {
  /** funkcja w organie, np. „PREZES ZARZĄDU” */
  role: string
  suspended: boolean
}

export interface KrsCompany {
  krs: string
  register: 'P' | 'S'
  name: string
  legalFormText: string | null
  legalFormKey: LegalForm | null
  nip: string | null
  regon: string | null
  street: string | null
  postalCode: string | null
  city: string | null
  voivodeship: string | null
  website: string | null
  eDeliveryAddress: string | null
  capital: { amount: number; currency: string } | null
  representation: { organ: string | null; method: string | null; members: KrsBoardMember[] } | null
  /** rodzaje prokury, np. [„ŁĄCZNA”, „SAMOODZIELNA”] */
  proxies: string[]
  pkd: PkdCode[]
  registeredAt: string | null
  lastEntryNo: number | null
  lastEntryDate: string | null
  removedAt: string | null
  /** wpisy z działu 6: likwidacja, upadłość, restrukturyzacja… */
  alerts: string[]
  /** dział 4: zaległości, wierzytelności, egzekucje */
  debts: string[]
  /** wspólnicy będący firmami (osoby są w API ukryte i ich nie zapisujemy); brak w odpisach sprzed 23.12.2026 */
  shareholders?: { name: string; krs: string | null; regon: string | null }[]
}

export type KrsFetchResult =
  { ok: true; data: KrsCompany } | { ok: false; status: 'invalid' | 'not_found' | 'unavailable'; error: string }

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const digits = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\D/g, '') : '')

/** Numer KRS z dowolnego zapisu („KRS 19193”, „0000019193”) → 10 cyfr albo null. */
export function normalizeKrs(raw: string | null | undefined): string | null {
  const d = digits(String(raw ?? '').replace(/^\s*krs/i, ''))
  if (!d || d.length > 10 || /^0+$/.test(d)) return null
  return d.padStart(10, '0')
}

/** „11.06.2001” → „2001-06-11”. */
export function krsDate(v: unknown): string | null {
  const s = str(v)
  if (!s) return null
  const m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})/)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null
}

/** „10150715600,00” → 10150715600 */
function amount(v: unknown): number | null {
  const s = str(v)
  if (!s) return null
  const n = Number(s.replace(/\s/g, '').replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

const filled = (v: unknown): boolean =>
  Array.isArray(v)
    ? v.some(filled)
    : v && typeof v === 'object'
      ? Object.values(v as Dict).some(filled)
      : v != null && v !== '' && v !== false

/** Dział 6 – wpisy, które oznaczają koniec albo kłopoty spółki (połączenie czy przekształcenie to nie alarm). */
export const KRS_ALERTS: Record<string, string> = {
  likwidacja: 'likwidacja',
  rozwiazanieUniewaznienie: 'rozwiązanie / unieważnienie spółki',
  postepowanieUpadlosciowe: 'postępowanie upadłościowe',
  upadlosc: 'upadłość',
  postepowanieRestrukturyzacyjne: 'restrukturyzacja',
  postepowanieNaprawcze: 'postępowanie naprawcze',
  zarzadPrzymusowy: 'zarząd przymusowy',
  zawieszenieDzialalnosci: 'zawieszenie działalności',
}

function street(a: Dict | undefined): string | null {
  if (!a) return null
  const ul = str(a.ulica)
  const no = [str(a.nrDomu), str(a.nrLokalu)].filter(Boolean).join('/')
  const s = [ul ?? str(a.miejscowosc), no].filter(Boolean).join(' ')
  return s || null
}

/** REGON z KRS ma często 14 cyfr z końcówką 00000 – dla firmy wystarczy 9. */
function regon(v: unknown): string | null {
  const d = digits(v)
  if (d.length === 14 && d.endsWith('00000')) return d.slice(0, 9)
  return d.length === 9 || d.length === 14 ? d : null
}

/** Odpis aktualny (JSON z api-krs) → dane do MiSK. null, gdy to nie jest odpis. */
export function parseKrsCompany(json: unknown, krsHint?: string): KrsCompany | null {
  const o = ((json as Dict | null)?.odpis ?? json) as Dict | undefined
  const dane = o?.dane as Dict | undefined
  if (!o || !dane) return null
  const head = (o.naglowekA ?? o.naglowekP ?? {}) as Dict
  const d1 = (dane.dzial1 ?? {}) as Dict
  const d2 = (dane.dzial2 ?? {}) as Dict
  const d4 = (dane.dzial4 ?? {}) as Dict
  const d6 = (dane.dzial6 ?? {}) as Dict
  const podmiot = (d1.danePodmiotu ?? {}) as Dict
  const ids = (podmiot.identyfikatory ?? {}) as Dict
  const sia = (d1.siedzibaIAdres ?? {}) as Dict
  const adres = sia.adres as Dict | undefined
  const siedziba = sia.siedziba as Dict | undefined
  const kap = ((d1.kapital as Dict | undefined)?.wysokoscKapitaluZakladowego ?? null) as Dict | null
  const capitalAmount = kap ? amount(kap.wartosc) : null

  const rep = d2.reprezentacja as Dict | Dict[] | undefined
  const repObj = (Array.isArray(rep) ? rep[0] : rep) as Dict | undefined
  const members: KrsBoardMember[] = ((repObj?.sklad as Dict[] | undefined) ?? []).map(m => ({
    role: str(m.funkcjaWOrganie) ?? 'członek organu',
    suspended: m.czyZawieszona === true,
  }))
  const proxies = ((d2.prokurenci as Dict[] | undefined) ?? []).map(p => str(p.rodzajProkury) ?? 'PROKURA')

  const formText = str(podmiot.formaPrawna)
  const name = str(podmiot.nazwa) ?? ''
  const nip = digits(ids.nip)
  const krs = normalizeKrs(str(head.numerKRS) ?? krsHint ?? '') ?? ''
  return {
    krs,
    register: String(head.rejestr ?? '').toUpperCase() === 'REJS' ? 'S' : 'P',
    name,
    legalFormText: formText,
    legalFormKey: guessLegalForm(formText) ?? guessLegalForm(name),
    nip: nip.length === 10 ? nip : null,
    regon: regon(ids.regon),
    street: street(adres),
    postalCode: str(adres?.kodPocztowy),
    city: str(adres?.miejscowosc) ?? str(siedziba?.miejscowosc),
    voivodeship: str(siedziba?.wojewodztwo),
    website: str(sia.adresStronyInternetowej),
    eDeliveryAddress: str(sia.adresDoDoreczenElektronicznychWpisanyDoBAE),
    capital: capitalAmount != null ? { amount: capitalAmount, currency: str(kap?.waluta) ?? 'PLN' } : null,
    representation: repObj
      ? { organ: str(repObj.nazwaOrganu), method: str(repObj.sposobReprezentacji), members }
      : members.length
        ? { organ: null, method: null, members }
        : null,
    proxies,
    pkd: parseKrsPkd({ odpis: o }),
    registeredAt: krsDate(head.dataRejestracjiWKRS),
    lastEntryNo: typeof head.numerOstatniegoWpisu === 'number' ? head.numerOstatniegoWpisu : null,
    lastEntryDate: krsDate(head.dataOstatniegoWpisu),
    removedAt: krsDate(head.dataWykreslenia),
    alerts: Object.keys(KRS_ALERTS).filter(k => filled(d6[k])),
    debts: Object.keys(d4).filter(k => filled(d4[k])),
    shareholders: parseKrsShareholders(d1),
  }
}

/**
 * Wspólnicy będący firmami z działu 1 (sp. z o.o., spółki osobowe, jedyny akcjonariusz). Bierzemy wpisy z nazwą;
 * osoby fizyczne (nazwisko i imiona, zamaskowane) pomijamy.
 */
export function parseKrsShareholders(d1: Dict): { name: string; krs: string | null; regon: string | null }[] {
  const out: { name: string; krs: string | null; regon: string | null }[] = []
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk)
    if (!v || typeof v !== 'object') return
    const o = v as Dict
    const name = str(o.nazwa)
    if (!name) return Object.values(o).forEach(walk)
    if (o.nazwisko || o.imiona || name.includes('***')) return
    const id = (o.identyfikator ?? o.identyfikatory ?? {}) as Dict
    const krsRaw = o.krs && typeof o.krs === 'object' ? (o.krs as Dict).krs : (o.krs ?? id.krs)
    out.push({ name, krs: normalizeKrs(digits(krsRaw)), regon: regon(o.regon ?? id.regon) })
  }
  for (const [k, v] of Object.entries(d1)) if (/^(wspolni|jedynyAkcjonariusz|komplementariusz)/i.test(k)) walk(v)
  return out
}

async function getOdpis(krs: string, rejestr: 'P' | 'S'): Promise<Response> {
  return fetch(`${KRS_API}/OdpisAktualny/${krs}?rejestr=${rejestr}&format=json`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12_000),
    cache: 'no-store',
  })
}

/** Odpis aktualny po numerze KRS: najpierw rejestr przedsiębiorców, potem stowarzyszeń (fundacje, stowarzyszenia). */
export async function fetchKrsCompany(raw: string): Promise<KrsFetchResult> {
  const krs = normalizeKrs(raw)
  if (!krs) return { ok: false, status: 'invalid', error: 'Numer KRS ma do 10 cyfr, np. 0000123456.' }
  try {
    for (const rejestr of ['P', 'S'] as const) {
      const res = await getOdpis(krs, rejestr)
      if (res.status === 404) continue
      if (!res.ok) return { ok: false, status: 'unavailable', error: `Rejestr KRS odpowiedział błędem ${res.status}.` }
      const data = parseKrsCompany(await res.json().catch(() => null), krs)
      if (!data) return { ok: false, status: 'unavailable', error: 'Rejestr KRS zwrócił nieczytelną odpowiedź.' }
      return { ok: true, data }
    }
    return { ok: false, status: 'not_found', error: `Nie ma w KRS podmiotu o numerze ${krs}.` }
  } catch (e) {
    return {
      ok: false,
      status: 'unavailable',
      error: `Rejestr KRS jest chwilowo niedostępny (${e instanceof Error ? e.message : 'błąd'}). Spróbuj za chwilę.`,
    }
  }
}

/** Biuletyn dzienny: numery KRS (10 cyfr) podmiotów z wpisem danego dnia. null = rejestr nie odpowiedział. */
export async function fetchKrsBulletin(day: string): Promise<Set<string> | null> {
  try {
    const res = await fetch(`${KRS_API}/Biuletyn/${day}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
      cache: 'no-store',
    })
    if (res.status === 404) return new Set()
    if (!res.ok) return null
    return parseKrsBulletin(await res.json().catch(() => null))
  } catch {
    return null
  }
}

export function parseKrsBulletin(json: unknown): Set<string> | null {
  if (!Array.isArray(json)) return null
  const out = new Set<string>()
  for (const v of json) {
    const k = normalizeKrs(String(v ?? ''))
    if (k) out.add(k)
  }
  return out
}

// Porównanie odpisów

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toUpperCase()
const roles = (c: KrsCompany) =>
  (c.representation?.members ?? [])
    .map(m => `${m.role}${m.suspended ? ' (zawieszony)' : ''}`)
    .sort()
    .join(', ')
const addr = (c: KrsCompany) => [c.street, [c.postalCode, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
const money = (c: KrsCompany) =>
  c.capital
    ? `${c.capital.amount.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c.capital.currency}`
    : 'brak'

export interface KrsChange {
  field: string
  text: string
  /** likwidacja, upadłość, wykreślenie – księgowa powinna zareagować od razu */
  important: boolean
}

/** Co się zmieniło między dwoma odpisami (prostym językiem). Pusta lista = bez zmian w ważnych polach. */
export function diffKrs(prev: KrsCompany, next: KrsCompany): KrsChange[] {
  const out: KrsChange[] = []
  const add = (field: string, text: string, important = false) => out.push({ field, text, important })
  if (!prev.removedAt && next.removedAt) add('removed', `spółka WYKREŚLONA z KRS (${next.removedAt})`, true)
  for (const k of next.alerts)
    if (!prev.alerts.includes(k)) add('alerts', `nowy wpis w dziale 6: ${KRS_ALERTS[k] ?? k}`, true)
  for (const k of prev.alerts)
    if (!next.alerts.includes(k)) add('alerts', `wykreślono wpis z działu 6: ${KRS_ALERTS[k] ?? k}`)
  for (const k of next.debts)
    if (!prev.debts.includes(k)) add('debts', `nowy wpis w dziale 4 (zaległości, egzekucje): ${k}`, true)
  if (norm(prev.name) !== norm(next.name)) add('name', `nazwa: „${prev.name}” → „${next.name}”`)
  if (norm(addr(prev)) !== norm(addr(next))) add('address', `adres: ${addr(prev) || '—'} → ${addr(next) || '—'}`)
  if (norm(prev.legalFormText) !== norm(next.legalFormText))
    add('legalForm', `forma prawna: ${prev.legalFormText ?? '—'} → ${next.legalFormText ?? '—'}`)
  if (roles(prev) !== roles(next))
    add('board', `skład zarządu: ${roles(prev) || 'brak'} → ${roles(next) || 'brak'} (sprawdź, kto może podpisywać)`)
  if (norm(prev.representation?.method) !== norm(next.representation?.method))
    add('representation', 'zmienił się sposób reprezentacji (kto i jak podpisuje w imieniu spółki)')
  if ([...prev.proxies].sort().join() !== [...next.proxies].sort().join())
    add('proxies', `prokura: ${prev.proxies.length || 'brak'} → ${next.proxies.length || 'brak'}`)
  if (money(prev) !== money(next)) add('capital', `kapitał zakładowy: ${money(prev)} → ${money(next)}`)
  const mainPkd = (c: KrsCompany) => c.pkd.find(p => p.main)?.code ?? null
  if (mainPkd(prev) !== mainPkd(next)) add('pkd', `przeważające PKD: ${mainPkd(prev) ?? '—'} → ${mainPkd(next) ?? '—'}`)
  else if (c2s(prev.pkd.map(p => p.code)) !== c2s(next.pkd.map(p => p.code)) && prev.pkd.length + next.pkd.length > 0)
    add('pkd', `lista kodów PKD: ${prev.pkd.length} → ${next.pkd.length}`)
  if (norm(prev.website) !== norm(next.website))
    add('website', `strona internetowa: ${prev.website ?? '—'} → ${next.website ?? '—'}`)
  return out
}

const c2s = (l: string[]) => [...l].sort().join()

/** Krótki opis „kto podpisuje” do okien i MiSKi. */
export function representationSummary(c: KrsCompany): string {
  const r = c.representation
  if (!r) return 'brak danych o reprezentacji w odpisie'
  const counts = new Map<string, number>()
  for (const m of r.members) counts.set(m.role, (counts.get(m.role) ?? 0) + 1)
  const who = [...counts].map(([role, n]) => (n > 1 ? `${role.toLowerCase()} ×${n}` : role.toLowerCase())).join(', ')
  const prok = c.proxies.length ? `; prokura: ${c.proxies.map(p => p.toLowerCase()).join(', ')}` : ''
  return `${r.organ ? `${r.organ.toLowerCase()}: ` : ''}${who || 'brak osób w organie'}${prok}`
}
