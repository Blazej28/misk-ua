/** Czyste funkcje „Zostań protokolantem firmy” (bez bazy) – używane w API i w testach. */

export const OFFER_PATH = '/protokolant/zaproszenie-firmy/'
export const offerExpired = (o: { expires_at: string }, now = Date.now()) => new Date(o.expires_at).getTime() < now
const digits = (s: unknown) => String(s ?? '').replace(/[^0-9A-Za-z]/g, '')

/** Firma podpowiadana na stronie prośby: ta z numerem z prośby (NIP albo REGON / IČO), a gdy firma jest jedna – ona. */
export function suggestedCompany(
  list: { id: string; nip: string | null; regon?: string | null }[],
  targetNip: string | null,
): string | null {
  const nip = digits(targetNip)
  if (nip) {
    const hit = list.find(c => digits(c.nip) === nip || (!!c.regon && digits(c.regon) === nip))
    if (hit) return hit.id
  }
  return list.length === 1 ? list[0].id : null
}
