/**
 * Sprzedaż zagraniczna: rodzaj transakcji (krajowa, WDT, eksport, usługi dla firm zagranicznych,
 * odwrotne obciążenie), podpowiedź rodzaju, sprawdzenie stawek i adnotacji oraz decyzja,
 * czy klasyfikację musi potwierdzić księgowa (albo osoba z uprawnieniem „finance”).
 *
 * Zasady:
 *  - stawki 0% / „np” / „oo” nigdy nie są dobierane automatycznie tylko dlatego, że nabywca jest z zagranicy,
 *  - rodzaj transakcji wybiera człowiek; system podpowiada i pilnuje zgodności stawek z rodzajem,
 *  - gdy klasyfikacja jest niejednoznaczna (sprzeczne dane, brak VIES, towary i usługi razem, wybór inny niż podpowiedź),
 *    faktury nie da się wystawić bez potwierdzenia uprawnionej osoby; potwierdzenie wiąże się z „odciskiem” danych
 *    (zmiana nabywcy, stawek albo rodzaju unieważnia potwierdzenie).
 *
 * Plik bez zależności serwerowych i identyczny w PL, SK i UA; kraj jest w foreign-trade-country.ts.
 */

import {
  FT_ANNOTATIONS,
  FT_HOME_COUNTRY,
  FT_HOME_IN_EU,
  FT_SPECIAL_RATES,
  FT_T,
  FT_ZERO_LIKE,
} from './foreign-trade-country'

export const TRANSACTION_TYPES = ['domestic', 'wdt', 'export', 'services_eu', 'services_non_eu', 'domestic_rc'] as const
export type TransactionType = (typeof TRANSACTION_TYPES)[number]

export function cleanTransactionType(v: unknown): TransactionType | null {
  return typeof v === 'string' && (TRANSACTION_TYPES as readonly string[]).includes(v) ? (v as TransactionType) : null
}

export const transactionLabel = (t: TransactionType) => FT_T.types[t]

/** Kraje UE (kody ISO; Grecja w VIES ma prefiks EL). */
export const EU_COUNTRIES = [
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'GR',
  'ES',
  'NL',
  'IE',
  'LT',
  'LU',
  'LV',
  'MT',
  'DE',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'SE',
  'HU',
  'IT',
]

/** Kod kraju ISO (EL → GR, XI = Irlandia Północna dla towarów traktujemy jak UE). */
export function isoCountry(c: string | null | undefined): string {
  const u = String(c ?? '')
    .trim()
    .toUpperCase()
  return u === 'EL' ? 'GR' : u
}

export function isEuCountry(c: string | null | undefined): boolean {
  const u = isoCountry(c)
  return EU_COUNTRIES.includes(u) || u === 'XI'
}

/** Prefiks numeru VAT UE (GR → EL). */
export function viesPrefix(c: string | null | undefined): string {
  const u = isoCountry(c)
  return u === 'GR' ? 'EL' : u
}

export type ViesStatus = 'valid' | 'invalid' | 'unavailable'
export type ItemKind = 'product' | 'service'

export interface ClassificationInput {
  buyer_country?: string | null
  buyer_id_type?: string | null
  buyer_eu_code?: string | null
  buyer_tax_id?: string | null
  transaction_type?: string | null
  vies_status?: string | null
  /** Pozycje po korekcie / pozycje faktury (bez „przed korektą”) */
  items: { vat_rate: string; kind?: ItemKind | null }[]
}

export interface Classification {
  /** Rodzaj przyjęty do sprawdzeń (wybrany albo, dla sprzedaży krajowej, domyślny) */
  type: TransactionType | null
  /** Podpowiedź systemu (null = z danych nie da się jednoznacznie wskazać) */
  suggested: TransactionType | null
  foreign: boolean
  /** Błędy blokujące wystawienie */
  errors: string[]
  /** Ostrzeżenia (nie blokują) */
  warnings: string[]
  /** Wymaga potwierdzenia przez uprawnioną osobę */
  needsConfirmation: boolean
  reasons: string[]
  /** Adnotacje do wydruku (teksty polskie – klucze tłumaczeń) */
  annotations: string[]
  /** Faktura z odwrotnym obciążeniem (P_18 = 1) */
  reverseCharge: boolean
}

const special = (code: string) => FT_ZERO_LIKE.includes(code)

/** Dla jakiego rodzaju transakcji przeznaczona jest stawka (null = stawka ogólna). */
export function typeForRate(code: string): TransactionType | null {
  for (const [t, codes] of Object.entries(FT_SPECIAL_RATES) as [TransactionType, readonly string[]][])
    if (codes.includes(code)) return t
  return null
}

export function isForeignBuyer(i: Pick<ClassificationInput, 'buyer_country' | 'buyer_id_type'>): boolean {
  const c = isoCountry(i.buyer_country)
  return (!!c && c !== FT_HOME_COUNTRY) || i.buyer_id_type === 'UE' || i.buyer_id_type === 'OTHER'
}

/** Kraj nabywcy do klasyfikacji: dla identyfikatora VAT UE – kraj z prefiksu. */
function buyerCountry(i: ClassificationInput): string {
  if (i.buyer_id_type === 'UE' && i.buyer_eu_code) return isoCountry(i.buyer_eu_code)
  return isoCountry(i.buyer_country) || FT_HOME_COUNTRY
}

function kindsOf(i: ClassificationInput): { goods: number; services: number; unknown: number } {
  const r = { goods: 0, services: 0, unknown: 0 }
  for (const it of i.items) {
    if (it.kind === 'product') r.goods++
    else if (it.kind === 'service') r.services++
    else r.unknown++
  }
  return r
}

/** Podpowiedź rodzaju transakcji z danych nabywcy i pozycji (z cennika: towar / usługa). */
export function suggestTransaction(i: ClassificationInput): TransactionType | null {
  const rcOnly = i.items.length > 0 && i.items.every(it => it.vat_rate === 'oo')
  if (!isForeignBuyer(i)) return rcOnly ? 'domestic_rc' : 'domestic'
  const country = buyerCountry(i)
  const k = kindsOf(i)
  const allGoods = k.goods > 0 && k.services === 0 && k.unknown === 0
  const allServices = k.services > 0 && k.goods === 0 && k.unknown === 0
  const euBusiness = FT_HOME_IN_EU && i.buyer_id_type === 'UE' && isEuCountry(country) && country !== FT_HOME_COUNTRY
  if (euBusiness) return allGoods ? 'wdt' : allServices ? 'services_eu' : null
  if (isEuCountry(country) && FT_HOME_IN_EU) {
    // konsument albo firma z UE bez numeru VAT UE: co do zasady VAT kraju sprzedawcy (albo OSS)
    return 'domestic'
  }
  if (country === FT_HOME_COUNTRY) return 'domestic'
  // spoza UE (dla wersji spoza UE: każdy kraj inny niż własny)
  return allGoods ? 'export' : allServices && i.buyer_id_type !== 'NONE' ? 'services_non_eu' : null
}

/** Sprawdza klasyfikację transakcji dla wystawienia faktury. */
export function classifyTransaction(i: ClassificationInput): Classification {
  const errors: string[] = []
  const warnings: string[] = []
  const reasons: string[] = []
  const foreign = isForeignBuyer(i)
  const chosen = cleanTransactionType(i.transaction_type)
  const suggested = suggestTransaction(i)
  const rates = [...new Set(i.items.map(it => it.vat_rate))]
  const specialRates = rates.filter(special)
  const type: TransactionType | null = chosen ?? (specialRates.length ? null : foreign ? null : suggested)
  const country = buyerCountry(i)
  const k = kindsOf(i)

  if (!type && (foreign || specialRates.length)) {
    if (specialRates.length) errors.push(FT_T.chooseType)
    else warnings.push(FT_T.domesticForeignRates)
  }

  // Stawka pasuje do rodzaju transakcji
  for (const r of specialRates) {
    const need = typeForRate(r)
    if (!need || !type) continue
    if (r === 'np I') {
      if (type !== 'services_non_eu') reasons.push(FT_T.reasonNpI)
      continue
    }
    if (need !== type) errors.push(FT_T.rateNeedsType(r, FT_T.types[need]))
  }

  const zeroForType = (t: TransactionType) =>
    rates.some(r => (FT_SPECIAL_RATES as Record<string, readonly string[]>)[t]?.includes(r))
  const euOther = isEuCountry(country) && country !== FT_HOME_COUNTRY
  const viesOk = i.vies_status === 'valid'

  if (type === 'wdt') {
    if (!FT_HOME_IN_EU || !euOther) errors.push(FT_T.wdtBuyerEu)
    if (zeroForType('wdt')) {
      if (i.buyer_id_type !== 'UE' || !i.buyer_tax_id) errors.push(FT_T.wdtVatId)
      else if (!viesOk) reasons.push(FT_T.reasonVies)
      reasons.push(FT_T.reasonWdtDocs)
    }
    if (k.services) reasons.push(k.goods ? FT_T.reasonMixedKinds : FT_T.reasonKindConflict(FT_T.types.wdt))
  }
  if (type === 'export') {
    if (FT_HOME_IN_EU ? isEuCountry(country) : country === FT_HOME_COUNTRY) errors.push(FT_T.exportOutsideEu)
    if (zeroForType('export')) reasons.push(FT_T.reasonExportDocs)
    if (k.services) reasons.push(k.goods ? FT_T.reasonMixedKinds : FT_T.reasonKindConflict(FT_T.types.export))
  }
  if (type === 'services_eu') {
    if (!FT_HOME_IN_EU || !euOther || i.buyer_id_type !== 'UE' || !i.buyer_tax_id) errors.push(FT_T.servicesEuBuyer)
    else if (!viesOk) reasons.push(FT_T.reasonVies)
    if (zeroForType('services_eu')) reasons.push(FT_T.reasonServicesEu)
    if (k.goods) reasons.push(k.services ? FT_T.reasonMixedKinds : FT_T.reasonKindConflict(FT_T.types.services_eu))
  }
  if (type === 'services_non_eu') {
    if (FT_HOME_IN_EU ? isEuCountry(country) : country === FT_HOME_COUNTRY) errors.push(FT_T.servicesNonEuBuyer)
    if (zeroForType('services_non_eu')) reasons.push(FT_T.reasonServicesNonEu)
    if (k.goods) reasons.push(k.services ? FT_T.reasonMixedKinds : FT_T.reasonKindConflict(FT_T.types.services_non_eu))
  }
  if (type === 'domestic' && foreign && !specialRates.length) warnings.push(FT_T.domesticForeignRates)

  // Faktura zagraniczna z 0%/np i jednocześnie stawkami krajowymi
  if (foreign && specialRates.length && rates.some(r => !special(r) && r !== 'zw')) reasons.push(FT_T.reasonMixedRates)
  // Wybór inny niż podpowiedź (gdy podpowiedź jest jednoznaczna)
  if (chosen && suggested && chosen !== suggested && (specialRates.length || foreign))
    reasons.push(FT_T.reasonNotSuggested(FT_T.types[chosen], FT_T.types[suggested]))

  if (type === 'services_non_eu' && i.buyer_id_type === 'NONE') reasons.push(FT_T.reasonNoBuyerId)

  // Potwierdzenie potrzebne, gdy coś jest niejednoznaczne. Dokumenty WDT / eksportu / charakter usługi
  // to warunki, które zawsze trzeba spełnić – przypominamy o nich (ostrzeżenie), ale same w sobie nie są
  // niejednoznacznością, gdy reszta danych jest spójna (rodzaj zgodny z danymi, VIES potwierdzony).
  const conditionReasons = new Set<string>([
    FT_T.reasonWdtDocs,
    FT_T.reasonExportDocs,
    FT_T.reasonServicesEu,
    FT_T.reasonServicesNonEu,
  ])
  const ambiguous = [...new Set(reasons.filter(r => !conditionReasons.has(r)))]
  for (const r of reasons) if (conditionReasons.has(r)) warnings.push(r)

  const annotations: string[] = []
  if (type === 'wdt' && zeroForType('wdt')) annotations.push(FT_ANNOTATIONS.wdt)
  if (type === 'export' && zeroForType('export')) annotations.push(FT_ANNOTATIONS.export)
  if (type === 'services_eu' && zeroForType('services_eu')) annotations.push(FT_ANNOTATIONS.services_eu)
  if (type === 'services_non_eu' && zeroForType('services_non_eu')) annotations.push(FT_ANNOTATIONS.services_non_eu)
  const reverseCharge = rates.includes('oo') || (type === 'services_eu' && zeroForType('services_eu'))
  if (reverseCharge) annotations.unshift(FT_ANNOTATIONS.reverse)

  return {
    type,
    suggested,
    foreign,
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
    needsConfirmation: ambiguous.length > 0,
    reasons: ambiguous,
    annotations,
    reverseCharge,
  }
}

/**
 * „Odcisk” danych, których dotyczy potwierdzenie klasyfikacji. Zmiana nabywcy (kraj, identyfikator),
 * stawek, rodzaju transakcji albo wyniku VIES unieważnia potwierdzenie.
 */
export function classificationFingerprint(i: ClassificationInput): string {
  const parts = [
    cleanTransactionType(i.transaction_type) ?? '',
    isoCountry(i.buyer_country),
    i.buyer_id_type ?? '',
    `${String(i.buyer_eu_code ?? '').toUpperCase()}${String(i.buyer_tax_id ?? '')
      .replace(/[\s-]/g, '')
      .toUpperCase()}`,
    [...new Set(i.items.map(it => `${it.vat_rate}:${it.kind ?? ''}`))].sort().join(','),
    i.vies_status ?? '',
  ]
  // Prosty, stabilny skrót (FNV-1a 32 bit) – wystarczy do porównania
  let h = 0x811c9dc5
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/** Czy zapisane potwierdzenie obejmuje bieżące dane. */
export function isClassificationConfirmed(
  i: ClassificationInput & { classification_fingerprint?: string | null; classification_confirmed_at?: string | null },
): boolean {
  return (
    !!i.classification_confirmed_at &&
    !!i.classification_fingerprint &&
    i.classification_fingerprint === classificationFingerprint(i)
  )
}
