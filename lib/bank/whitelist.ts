/**
 * Sprawdzenie rachunku kontrahenta na białej liście VAT (wykaz podatników VAT, API MF wl-api.mf.gov.pl, bez klucza).
 * Płatność powyżej 15 000 zł na rachunek spoza wykazu wyłącza koszt podatkowy i grozi solidarną odpowiedzialnością za VAT.
 */
export type WhitelistStatus = 'ok' | 'not_listed' | 'error' | 'skipped'

export const WHITELIST_LIMIT = 15_000

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

/** Poprawny NIP (10 cyfr, suma kontrolna) i rachunek (26 cyfr). */
export function canCheck(nip: string | null | undefined, account: string | null | undefined): boolean {
  const n = digits(nip)
  if (n.length !== 10 || digits(account).length !== 26) return false
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7]
  const sum = w.reduce((s, x, i) => s + x * Number(n[i]), 0)
  return sum % 11 === Number(n[9])
}

/** Data (YYYY-MM-DD) w Polsce. */
const todayPl = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })

/** Pyta API MF: czy rachunek jest przypisany do NIP na dziś. Nie rzuca. */
export async function checkWhitelist(nip: string, account: string): Promise<{ status: WhitelistStatus; requestId: string | null; error?: string }> {
  if (!canCheck(nip, account)) return { status: 'skipped', requestId: null, error: 'Brak poprawnego NIP albo numeru rachunku (26 cyfr)' }
  try {
    const res = await fetch(`https://wl-api.mf.gov.pl/api/check/nip/${digits(nip)}/bank-account/${digits(account)}?date=${todayPl()}`, { signal: AbortSignal.timeout(8000) })
    const j = (await res.json().catch(() => null)) as { result?: { accountAssigned?: string; requestId?: string }; message?: string } | null
    if (!res.ok || !j?.result) return { status: 'error', requestId: null, error: j?.message || `Wykaz VAT nie odpowiedział (${res.status})` }
    return { status: j.result.accountAssigned === 'TAK' ? 'ok' : 'not_listed', requestId: j.result.requestId ?? null }
  } catch (e) {
    return { status: 'error', requestId: null, error: (e as Error).message }
  }
}
