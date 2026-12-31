/**
 * Wspólny klient JSON dla ekranów (fetch + JSON + błąd z treścią z serwera w `err.data`).
 * Wcześniej leżał w module faktur (components/invoicing/api.ts) i importowało go ~140 plików innych modułów
 * (przegląd architektury A1-02).
 */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(json.error || `Błąd ${res.status}`) as Error & { data?: unknown; code?: string }
    err.data = json
    // Stały klucz komunikatu z apiError (lib/http/api-errors.ts), gdy trasa go podała
    if (typeof json.code === 'string') err.code = json.code
    throw err
  }
  return json as T
}
