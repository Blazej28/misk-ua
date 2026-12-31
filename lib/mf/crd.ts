/**
 * Centralne Repozytorium Wzorów (crd.gov.pl): oficjalne schematy XSD e-deklaracji MF
 * i arkusze stylów XSL, które zamieniają XML zeznania w urzędowy wygląd formularza.
 *
 * Pobieramy je po stronie serwera (przeglądarka nie może sięgać do crd.gov.pl: inna domena, http)
 * i trzymamy w pamięci funkcji. Dozwolone są wyłącznie ścieżki wzorów i schematów dziedzinowych.
 */

const CRD_HOSTS = ['https://crd.gov.pl', 'http://crd.gov.pl']
const ALLOWED = /^\/(wzor\/\d{4}\/\d{2}\/\d{2}\/\d+\/[\w.\-()]*|xml\/schematy\/[\w./\-()]+)$/
const cache = new Map<string, { at: number; body: string; type: string }>()
const TTL = 12 * 3600 * 1000

export function isAllowedCrdPath(path: string): boolean {
  return ALLOWED.test(path) && !path.includes('..')
}

/** Pobiera plik z crd.gov.pl (najpierw https, potem http). path np. /wzor/2025/12/19/14090/schemat.xsd */
export async function fetchCrd(path: string): Promise<{ body: string; type: string }> {
  if (!isAllowedCrdPath(path)) throw new Error('Niedozwolona ścieżka CRD')
  const hit = cache.get(path)
  if (hit && Date.now() - hit.at < TTL) return hit
  let lastErr: unknown = null
  for (const host of CRD_HOSTS) {
    try {
      const res = await fetch(host + path, {
        signal: AbortSignal.timeout(20_000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; misk-e-deklaracje)' },
        next: { revalidate: 86_400 },
      })
      if (!res.ok) {
        lastErr = new Error(`crd.gov.pl odpowiedział ${res.status}`)
        if (res.status === 404) break
        continue
      }
      const buf = Buffer.from(await res.arrayBuffer())
      const type = res.headers.get('content-type') || 'text/plain'
      const out = { at: Date.now(), body: buf.toString('utf8'), type }
      if (cache.size > 300) cache.clear()
      cache.set(path, out)
      return out
    } catch (e) {
      lastErr = e
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Nie udało się pobrać wzoru z crd.gov.pl')
}

/** Adresy crd.gov.pl w XSD/XSL zamieniamy na nasze proxy, żeby importy działały z naszej domeny. */
export function rewriteCrdUrls(text: string, prefix = '/api/mf-wzory'): string {
  return text.replace(/https?:\/\/crd\.gov\.pl(\/(?:wzor|xml\/schematy)\/[^"'\s<>]+)/g, (_m, p: string) => prefix + p)
}
