import { createCipheriv, createDecipheriv, createHmac } from 'crypto'
import { readKeys, writeKey } from '@/lib/security/data-key'

/**
 * Szyfrowanie numerów PESEL (i podobnych identyfikatorów osób) w bazie – AES-256-GCM, deterministycznie
 * (IV = HMAC z wartości), więc wyszukiwanie „równa się” dalej działa, a w bazie nie ma jawnego numeru.
 *
 * Działa w jednym miejscu: w fetch klienta bazy (lib/supabase/server.ts → piiFetch), więc reszta kodu widzi
 * zwykłe numery i nic nie trzeba zmieniać w modułach Kadr, ZUS czy umów:
 *  - zapis (POST/PATCH/PUT do tabel z PII_COLUMNS) → kolumny szyfrowane,
 *  - filtry `kolumna=eq.` / `neq.` / `in.(…)` na tych kolumnach → wartość szyfrowana tak samo,
 *  - odpowiedź z bazy → każda wartość tekstowa zaczynająca się od `pp1.` odszyfrowana (też w złączeniach i RPC).
 * Stare jawne wartości czytają się bez zmian; /nimda/klucze-szyfrowania → „Przeszyfruj” szyfruje je.
 * Klucz: jak inne dane (lib/security/data-key.ts, etykieta 'pii').
 */

export const PII_PREFIX = 'pp1.'
const LABEL = 'pii'
const LEGACY = ['SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'] as const

/** Tabele i kolumny z numerami identyfikacyjnymi osób. */
export const PII_COLUMNS: Record<string, readonly string[]> = {
  // AML: PESEL i numer dokumentu tożsamości z karty klienta biura
  aml_persons: ['id_number', 'id_document'],
  // id_doc_number: seria i numer dowodu albo paszportu (audyt T1-02)
  attendance_workers: ['pesel', 'id_doc_number'],
  employees: ['pesel', 'id_doc_number'],
  // Kancelaria notarialna: strony aktów i osoby, które je reprezentują
  notary_clients: ['pesel', 'id_document', 'rep_pesel', 'rep_document'],
  personal_accounts: ['pesel'],
  zus_client_settings: ['owner_pesel'],
}

/**
 * Kolumny JSON z numerami osób w środku (np. wniosek „Załóż firmę”: PESEL właściciela, zarządu i wspólników).
 * Przy zapisie szyfrowane są wartości pod tymi kluczami na każdym poziomie JSON-a. Odczyt jak wyżej (`pp1.`).
 */
export const PII_JSON_KEYS: Record<string, { column: string; keys: readonly string[] }> = {
  company_formations: { column: 'data', keys: ['pesel', 'idNumber'] },
  notary_clients: { column: 'owners', keys: ['pesel'] },
}

/** Szyfruje wartości tekstowe pod kluczami PII w dowolnie zagnieżdżonym JSON-ie. */
export function sealPiiJson(
  v: unknown,
  keys: readonly string[],
  seal: (s: string) => string = s => sealPii(s) as string,
): unknown {
  if (Array.isArray(v)) return v.map(x => sealPiiJson(x, keys, seal))
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v as Record<string, unknown>))
      out[k] = keys.includes(k) && typeof x === 'string' ? seal(x) : sealPiiJson(x, keys, seal)
    return out
  }
  return v
}

/** Nazwy pól w treści zapisu, które oznaczają dane do zaszyfrowania w tej tabeli. */
function piiBodyFields(table: string): string[] {
  return [...(PII_COLUMNS[table] ?? []), ...(PII_JSON_KEYS[table] ? [PII_JSON_KEYS[table].column] : [])]
}

function macKey(enc: Buffer): Buffer {
  return createHmac('sha256', enc).update('pii-iv').digest()
}

function sealWith(key: Buffer, plain: string): string {
  const iv = createHmac('sha256', macKey(key)).update(plain, 'utf8').digest().subarray(0, 12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return PII_PREFIX + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url')
}

/** Szyfruje wartość (ta sama wartość → ten sam wynik przy tym samym kluczu). Puste i już zaszyfrowane bez zmian. */
export function sealPii<T>(value: T): T | string {
  if (typeof value !== 'string' || value === '' || value.startsWith(PII_PREFIX)) return value
  return sealWith(writeKey(LABEL, LEGACY, 'Brak sekretu serwera do szyfrowania danych osobowych'), value)
}

/** Odszyfrowuje; jawna wartość wraca bez zmian; gdy żaden klucz nie pasuje – wartość zaszyfrowana (nie gubimy danych). */
export function openPii<T>(value: T): T | string {
  if (typeof value !== 'string' || !value.startsWith(PII_PREFIX)) return value
  const raw = Buffer.from(value.slice(PII_PREFIX.length), 'base64url')
  for (const key of readKeys(LABEL, LEGACY)) {
    try {
      const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12))
      d.setAuthTag(raw.subarray(12, 28))
      return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
    } catch {
      /* następny klucz */
    }
  }
  return value
}

/** true, gdy wartość jest zaszyfrowana bieżącym kluczem zapisu. */
export function piiIsCurrent(value: string): boolean {
  if (!value.startsWith(PII_PREFIX)) return false
  const plain = openPii(value)
  return plain !== value && sealPii(plain) === value
}

/** Zapis: szyfruje kolumny PII w obiekcie albo tablicy obiektów. */
export function sealPiiRows(table: string, body: unknown): unknown {
  const cols = PII_COLUMNS[table] ?? []
  const json = PII_JSON_KEYS[table]
  if (!cols.length && !json) return body
  const one = (row: unknown) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return row
    const out = { ...(row as Record<string, unknown>) }
    for (const c of cols) if (c in out) out[c] = sealPii(out[c])
    if (json && json.column in out) out[json.column] = sealPiiJson(out[json.column], json.keys)
    return out
  }
  return Array.isArray(body) ? body.map(one) : one(body)
}

/** Odczyt: odszyfrowuje każdą wartość `pp1.…` w odpowiedzi (także w złączeniach). */
export function openPiiDeep(v: unknown): unknown {
  if (typeof v === 'string') return v.startsWith(PII_PREFIX) ? openPii(v) : v
  if (Array.isArray(v)) return v.map(openPiiDeep)
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = openPiiDeep(x)
    return out
  }
  return v
}

/** Wszystkie postaci zaszyfrowane wartości (bieżący klucz i starsze), żeby filtr trafiał też w wiersze sprzed zmiany klucza. */
function sealedVariants(plain: string): string[] {
  if (plain.startsWith(PII_PREFIX)) return [plain]
  const out: string[] = []
  for (const key of readKeys(LABEL, LEGACY)) {
    const v = sealWith(key, plain)
    if (!out.includes(v)) out.push(v)
  }
  return out.length ? out : [String(sealPii(plain))]
}

/** Filtry PostgREST na kolumnach PII: eq./neq./in.(…) dostają wartość zaszyfrowaną (każdym kluczem odczytu). */
export function sealPiiFilters(url: URL, table: string): URL {
  const cols = PII_COLUMNS[table]
  if (!cols) return url
  const out = new URL(url.toString())
  for (const c of cols) {
    const vals = out.searchParams.getAll(c)
    if (!vals.length) continue
    out.searchParams.delete(c)
    for (const v of vals) {
      const m = /^(not\.)?(eq|neq)\.([\s\S]*)$/.exec(v)
      const inM = /^(not\.)?in\.\(([\s\S]*)\)$/.exec(v)
      if (m) {
        const vs = sealedVariants(m[3])
        const neg = (m[1] ? 1 : 0) + (m[2] === 'neq' ? 1 : 0)
        if (vs.length === 1) out.searchParams.append(c, `${m[1] ?? ''}${m[2]}.${vs[0]}`)
        else out.searchParams.append(c, `${neg % 2 ? 'not.' : ''}in.(${vs.map(x => `"${x}"`).join(',')})`)
      } else if (inM)
        out.searchParams.append(
          c,
          `${inM[1] ?? ''}in.(${inM[2]
            .split(',')
            .map(x => {
              const q = x.startsWith('"') && x.endsWith('"')
              const plain = q ? x.slice(1, -1) : x
              return plain
                ? sealedVariants(plain)
                    .map(v => `"${v}"`)
                    .join(',')
                : x
            })
            .join(',')})`,
        )
      else out.searchParams.append(c, v)
    }
  }
  return out
}

function restTable(url: URL): string | null {
  const m = /\/rest\/v1\/([^/?]+)$/.exec(url.pathname)
  return m && m[1] !== 'rpc' ? decodeURIComponent(m[1]) : null
}

/**
 * fetch dla klienta bazy: szyfruje PII w zapisach i filtrach, odszyfrowuje w odpowiedziach.
 * `next` – fetch, który faktycznie wysyła żądanie (np. z nagłówkami historii działań).
 */
export async function piiFetch(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  next: typeof fetch = fetch,
): Promise<Response> {
  let urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  let url: URL
  try {
    url = new URL(urlStr)
  } catch {
    return next(input, init)
  }
  if (!url.pathname.includes('/rest/v1/')) return next(input, init)

  const table = restTable(url)
  let reqInit = init
  if (table && (PII_COLUMNS[table] || PII_JSON_KEYS[table])) {
    if (PII_COLUMNS[table]) {
      url = sealPiiFilters(url, table)
      urlStr = url.toString()
    }
    const body = init?.body
    if (typeof body === 'string' && body && piiBodyFields(table).some(c => body.includes(`"${c}"`))) {
      try {
        reqInit = { ...init, body: JSON.stringify(sealPiiRows(table, JSON.parse(body))) }
      } catch {
        /* nie JSON – bez zmian */
      }
    }
    input = input instanceof Request ? new Request(urlStr, input) : urlStr
  }

  const res = await next(input, reqInit)
  const type = res.headers.get('content-type') ?? ''
  if (!type.includes('json') || [101, 204, 205, 304].includes(res.status)) return res
  const text = await res.text()
  if (!text.includes(PII_PREFIX))
    return new Response(text === '' ? null : text, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    })
  let outText = text
  try {
    outText = JSON.stringify(openPiiDeep(JSON.parse(text)))
  } catch {
    /* zostaw jak jest */
  }
  const headers = new Headers(res.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')
  return new Response(outText, { status: res.status, statusText: res.statusText, headers })
}
