/** Numer rejestrowy BDO: 9 cyfr (z zerami na początku, np. 000673271). */

/** Adres wyszukiwarki rejestru BDO z wpisanym NIP-em (publiczny rejestr podmiotów). */
export function bdoRegistryUrl(nip: string | null | undefined) {
  const n = String(nip ?? '').replace(/\D/g, '')
  return `https://rejestr-bdo.mos.gov.pl/Registry/Index${n ? `?queryString=${n}` : ''}`
}

/** Czyści i sprawdza numer BDO z formularza. Puste pole = brak numeru. */
export function normalizeBdo(v: unknown): { value: string | null; error?: string } {
  const raw = typeof v === 'string' ? v.trim() : ''
  if (!raw) return { value: null }
  const digits = raw.replace(/[\s-]/g, '')
  if (!/^\d{1,9}$/.test(digits)) return { value: null, error: 'Numer BDO to 9 cyfr (np. 000673271).' }
  return { value: digits.padStart(9, '0') }
}
