/**
 * Rozpoznawanie dokumentów i operacji dotyczących ZUS oraz urzędów (skarbowy, celno-skarbowy, gmina – podatki).
 * Używane przez „Moje dokumenty” (przeniesienie do „Podatki i ZUS”) i listę operacji z wyciągów.
 */

export type TaxAuthority = 'zus' | 'us'

export const TAX_AUTHORITY_LABEL: Record<TaxAuthority, string> = {
  zus: 'ЄСВ',
  us: 'Податки',
}

const ZUS_RE =
  /\bZUS\b|ZAK[ŁL]AD UBEZPIECZE[ŃN] SPO[ŁL]ECZNYCH|\bPUE\b.{0,10}ZUS|\bKRUS\b|SK[ŁL]ADK[AIE]?\s+(SPO[ŁL]ECZN|ZDROWOTN|EMERYTALN)/i
// UA: єдиний соціальний внесок i ПФУ; \b nie działa z cyrylicą, więc granice liter sprawdzamy sami
const ESV_RE = /(?<![а-яіїєґ])(ЄСВ|єдин\S*\s+(соціальн\S*\s+)?внес\S*|пенсійн\S*\s+фонд\S*)(?![а-яіїєґ])/i

// „у т.ч. ПДВ” jest w tytule zwykłej płatności, dlatego sam ПДВ liczy się tylko przy „сплата / декларація”
const UA_TAX_RE =
  /(?<![а-яіїєґ])(ПДФО|військов\S*\s+зб[оі]р\S*|єдин\S*\s+подат\S*|подат\S*\s+на\s+прибуток|(сплата|декларац\S*|зобов.язання)\s+(з\s+|по\s+)?ПДВ|ГУ\s+ДПС|ДПС|податков\S*\s+(служб|інспекц|розрахунок|повідомлення)\S*|Держказначейств\S*|Казначейств\S*)(?![а-яіїєґ])/i

// Skróty pisane wielkimi literami (bez /i, żeby nie łapać zwykłych słów)
const ZUS_UPPER = /\b(DRA|RCA|RSA)\b/
const US_UPPER = /\bUS\s+[A-ZŁŚŻŹĆŃÓ]/
const US_RE =
  /URZ[ĄA]D(U|EM)?\s+SKARBOW|URZ[ĄA]D(U|EM)?\s+CELNO|IZB[AY] ADMINISTRACJI SKARBOWEJ|KRAJOW[AEJ]+ ADMINISTRACJ[AI] SKARBOW|MIKRORACHUN|\/TI\/|\bPIT[- ]?\d|\bCIT[- ]?\d|\bVAT[- ]?(7|8|9|UE)\b|\bJPK\b|PODAT(EK|KU|KÓW|KOW)|\bPPE\b|\bPCC\b/i

/** ZUS / urząd na podstawie tekstu (nazwa, tytuł, kontrahent, opis). null = nie dotyczy. */
export function taxAuthorityFromText(...parts: (string | null | undefined)[]): TaxAuthority | null {
  const text = parts.filter(Boolean).join(' ')
  if (!text.trim()) return null
  if (ESV_RE.test(text)) return 'zus'
  if (UA_TAX_RE.test(text)) return 'us'
  if (ZUS_RE.test(text) || ZUS_UPPER.test(text)) return 'zus'
  if (US_RE.test(text) || US_UPPER.test(text)) return 'us'
  return null
}

/** Sam NIP (10 cyfr) z dowolnego zapisu. */
export const cleanNip = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '').replace(/^48(?=\d{10}$)/, '')
