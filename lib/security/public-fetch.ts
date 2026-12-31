import http from 'node:http'
import https from 'node:https'
import type { LookupFunction } from 'node:net'
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib'
import { publicLookup } from '@/lib/security/public-address'

export interface PublicResponse {
  status: number
  headers: http.IncomingHttpHeaders
  bytes: Uint8Array
}

/** Odpowiedź przekroczyła `maxBytes` (kod błędu). */
export const TOO_LARGE_CODE = 'ETOOLARGE'

const tooLarge = () => Object.assign(new Error('odpowiedź za duża'), { code: TOO_LARGE_CODE })

/**
 * GET pod adres spoza aplikacji, bez przekierowań. Adres IP sprawdza publicLookup w chwili połączenia (audyt 22.12.2026,
 * S02), a odbiór przerywa się po przekroczeniu `maxBytes`, zanim cały plik trafi do pamięci.
 */
export function fetchPublic(
  url: string,
  o: { timeoutMs: number; maxBytes: number; headers?: Record<string, string>; lookup?: LookupFunction },
): Promise<PublicResponse> {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const req = (u.protocol === 'https:' ? https : http).request(
      u,
      {
        // Bez współdzielonych połączeń: każde przechodzi przez lookup
        agent: false,
        lookup: o.lookup ?? publicLookup,
        signal: AbortSignal.timeout(o.timeoutMs),
        headers: { accept: '*/*', 'accept-encoding': 'identity', ...o.headers },
      },
      res => {
        res.on('error', reject)
        const status = res.statusCode ?? 0
        const done = (bytes: Uint8Array) => resolve({ status, headers: res.headers, bytes })
        // Treść potrzebna jest tylko z udanej odpowiedzi
        if (status < 200 || status >= 300) {
          done(new Uint8Array())
          res.destroy()
          return
        }
        if (Number(res.headers['content-length'] ?? 0) > o.maxBytes) {
          reject(tooLarge())
          res.destroy()
          return
        }
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (c: Buffer) => {
          size += c.length
          if (size > o.maxBytes) {
            reject(tooLarge())
            res.destroy()
          } else chunks.push(c)
        })
        res.on('end', () => {
          try {
            done(decode(Buffer.concat(chunks), res.headers['content-encoding'], o.maxBytes))
          } catch (e) {
            reject((e as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE' ? tooLarge() : e)
          }
        })
      },
    )
    req.on('error', reject)
    req.end()
  })
}

/** Serwer, który mimo `accept-encoding: identity` skompresował odpowiedź. */
function decode(buf: Buffer, encoding: string | undefined, maxOutputLength: number): Uint8Array {
  const enc = (encoding ?? '').trim().toLowerCase()
  if (enc === 'gzip' || enc === 'x-gzip') return gunzipSync(buf, { maxOutputLength })
  if (enc === 'br') return brotliDecompressSync(buf, { maxOutputLength })
  if (enc === 'deflate') return inflateSync(buf, { maxOutputLength })
  return buf
}
