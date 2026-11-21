/**
 * Rozpoznawanie dokumentów i operacji dotyczących ZUS oraz urzędów (skarbowy, celno-skarbowy, gmina – podatki).
 * Używane przez „Moje dokumenty” (przeniesienie do „Podatki i ZUS”) i listę operacji z wyciągów.
 */

export type TaxAuthority = 'zus' | 'us'

export const TAX_AUTHORITY_LABEL: Record<TaxAuthority, string> = {
  zus: 'ZUS',
  us: 'Urząd skarbowy / podatki',
}

const ZUS_RE = /\bZUS\b|ZAK[ŁL]AD UBEZPIECZE[ŃN] SPO[ŁL]ECZNYCH|\bPUE\b.{0,10}ZUS|\bKRUS\b|SK[ŁL]ADK[AIE]?\s+(SPO[ŁL]ECZN|ZDROWOTN|EMERYTALN)/i
// Skróty pisane wielkimi literami (bez /i, żeby nie łapać zwykłych słów)
const ZUS_UPPER = /\b(DRA|RCA|RSA)\b/
const US_UPPER = /\bUS\s+[A-ZŁŚŻŹĆŃÓ]/
const US_RE =
  /URZ[ĄA]D(U|EM)?\s+SKARBOW|URZ[ĄA]D(U|EM)?\s+CELNO|IZB[AY] ADMINISTRACJI SKARBOWEJ|KRAJOW[AEJ]+ ADMINISTRACJ[AI] SKARBOW|MIKRORACHUN|\/TI\/|\bPIT[- ]?\d|\bCIT[- ]?\d|\bVAT[- ]?(7|8|9|UE)\b|\bJPK\b|PODAT(EK|KU|KÓW|KOW)|\bPPE\b|\bPCC\b/i

/** ZUS / urząd na podstawie tekstu (nazwa, tytuł, kontrahent, opis). null = nie dotyczy. */
export function taxAuthorityFromText(...parts: (string | null | undefined)[]): TaxAuthority | null {
  const text = parts.filter(Boolean).join(' ')
  if (!text.trim()) return null
  if (ZUS_RE.test(text) || ZUS_UPPER.test(text)) return 'zus'
  if (US_RE.test(text) || US_UPPER.test(text)) return 'us'
  return null
}

/** Sam NIP (10 cyfr) z dowolnego zapisu. */
export const cleanNip = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '').replace(/^48(?=\d{10}$)/, '')
