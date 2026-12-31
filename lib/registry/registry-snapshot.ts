import { WL_API } from '@/lib/registry/wl-api'
import { ceidgToken } from '@/lib/registry/ceidg-token'
import type { KrsChange } from '@/lib/registry/krs'

/**
 * Stan firmy w wykazie podatników VAT (MF) i w CEIDG do codziennego porównania (lib/registry/registry-watch.ts).
 * Zapisujemy tylko to, co porównujemy: status, nazwę i adres (bez rachunków, PESEL i osób).
 */

export type WatchedRegistry = 'vat' | 'ceidg'
export interface RegistrySnapshot {
  /** false = rejestr odpowiedział, że nie ma takiego wpisu */
  found: boolean
  status: string | null
  name: string | null
  address: string | null
}
export type RegistryChange = KrsChange

/** Rejestr nie odpowiedział poprawnie; stop = nie pytać dalej w tym przebiegu (klucz odrzucony, limit, awaria). */
export class RegistryUnavailable extends Error {
  constructor(
    message: string,
    public stop = true,
  ) {
    super(message)
  }
}

const NONE: RegistrySnapshot = { found: false, status: null, name: null, address: null }
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim() : null)
const isJson = (r: Response) => (r.headers.get('content-type') ?? '').toLowerCase().includes('json')

export const VAT_BATCH = 30

/** Odpowiedź /api/search/nips → stan po NIP-ie. NIP-y, których w odpowiedzi nie ma, pomijamy (stan nieznany). */
export function parseVatEntries(json: unknown): Map<string, RegistrySnapshot> {
  const out = new Map<string, RegistrySnapshot>()
  const entries = (json as { result?: { entries?: unknown } } | null)?.result?.entries
  if (!Array.isArray(entries)) return out
  for (const e of entries as { identifier?: unknown; subjects?: unknown; error?: unknown }[]) {
    const nip = text(e?.identifier)
    if (!nip || e.error || !Array.isArray(e.subjects)) continue
    const s = e.subjects[0] as Record<string, unknown> | undefined
    out.set(
      nip,
      s
        ? {
            found: true,
            status: text(s.statusVat),
            name: text(s.name),
            address: text(s.workingAddress) ?? text(s.residenceAddress),
          }
        : NONE,
    )
  }
  return out
}

/** Najwyżej 30 NIP-ów w jednym zapytaniu (limit dzienny wykazu liczy zapytania). */
export async function fetchVatSnapshots(nips: string[], day: string): Promise<Map<string, RegistrySnapshot>> {
  const res = await fetch(`${WL_API}/api/search/nips/${nips.join(',')}?date=${day}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
    cache: 'no-store',
  })
  if (!res.ok || !isJson(res)) throw new RegistryUnavailable(`wykaz VAT nie odpowiedział (HTTP ${res.status})`)
  return parseVatEntries(await res.json())
}

/** Kilka wpisów z jednym NIP-em (np. wykreślony i nowy): liczy się czynny. */
const CEIDG_ORDER = ['AKTYWNY', 'WYLACZNIE_W_FORMIE_SPOLKI', 'OCZEKUJE_NA_ROZPOCZECIE_DZIALANOSCI', 'ZAWIESZONY']
const rank = (s: unknown) => {
  const i = CEIDG_ORDER.indexOf(String(s ?? ''))
  return i < 0 ? CEIDG_ORDER.length : i
}

/** Odpowiedź /firmy?nip= → stan. null = odpowiedź nie wygląda jak lista firm. */
export function parseCeidgFirms(json: unknown): RegistrySnapshot | null {
  const firms = (json as { firmy?: unknown } | null)?.firmy
  if (!Array.isArray(firms)) return null
  const f = [...(firms as Record<string, unknown>[])].sort((a, b) => rank(a.status) - rank(b.status))[0]
  if (!f) return NONE
  const a = (f.adresDzialalnosci ?? {}) as Record<string, unknown>
  const no = [text(a.budynek), text(a.lokal)].filter(Boolean).join('/')
  const street = [text(a.ulica) ?? (no ? text(a.miasto) : null), no].filter(Boolean).join(' ')
  const city = [text(a.kod) ?? text(a.kodPocztowy), text(a.miasto)].filter(Boolean).join(' ')
  return {
    found: true,
    status: text(f.status),
    name: text(f.nazwa),
    address: [street, city].filter(Boolean).join(', ') || null,
  }
}

export async function fetchCeidgSnapshot(nip: string): Promise<RegistrySnapshot> {
  const token = ceidgToken()
  if (!token) throw new RegistryUnavailable('brak klucza CEIDG')
  const res = await fetch(`https://dane.biznes.gov.pl/api/ceidg/v3/firmy?nip=${nip}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(12_000),
    cache: 'no-store',
  })
  if (res.status === 204) return NONE
  if (!res.ok || !isJson(res))
    throw new RegistryUnavailable(`CEIDG nie odpowiedział (HTTP ${res.status})`, res.status !== 404)
  const s = parseCeidgFirms(await res.json())
  if (!s) throw new RegistryUnavailable('CEIDG: nieznany format odpowiedzi')
  return s
}

const CEIDG_STATUS: Record<string, string> = {
  AKTYWNY: 'aktywny',
  ZAWIESZONY: 'zawieszony',
  WYKRESLONY: 'wykreślony',
  OCZEKUJE_NA_ROZPOCZECIE_DZIALANOSCI: 'oczekuje na rozpoczęcie działalności',
  WYLACZNIE_W_FORMIE_SPOLKI: 'działalność wyłącznie w formie spółki',
}

/** Status słowami, np. „Czynny”, „nie ma w wykazie”, „zawieszony”. */
export function statusText(source: WatchedRegistry, s: RegistrySnapshot): string {
  if (!s.found) return source === 'vat' ? 'nie ma w wykazie' : 'brak wpisu'
  if (!s.status) return '—'
  return source === 'ceidg' ? (CEIDG_STATUS[s.status] ?? s.status) : s.status
}

const norm = (s: string | null) =>
  (s ?? '')
    .replace(/[\s.,]+/g, ' ')
    .trim()
    .toUpperCase()

export function diffRegistry(
  source: WatchedRegistry,
  prev: RegistrySnapshot,
  next: RegistrySnapshot,
): RegistryChange[] {
  const out: RegistryChange[] = []
  const was = statusText(source, prev)
  const is = statusText(source, next)
  if (norm(was) !== norm(is)) {
    const good = source === 'vat' ? 'Czynny' : 'AKTYWNY'
    out.push({
      field: 'status',
      text: `${source === 'vat' ? 'status VAT' : 'status w CEIDG'}: ${was} → ${is}`,
      important: prev.status === good && next.status !== good,
    })
  }
  // Nazwę i adres porównujemy tylko, gdy rejestr podał je w obu odczytach (brak pola to nie zmiana)
  if (prev.name && next.name && norm(prev.name) !== norm(next.name))
    out.push({ field: 'name', text: `nazwa: „${prev.name}” → „${next.name}”`, important: false })
  if (prev.address && next.address && norm(prev.address) !== norm(next.address))
    out.push({ field: 'address', text: `adres: ${prev.address} → ${next.address}`, important: false })
  return out
}
