/**
 * Ekrany tylko dla Polski, wyłączone w MiSK Україна (KSeF, ZUS, JPK/VAT-UE, PIT, PPK, przetargi,
 * checklisty JDG, legalizacja pobytu w PL). Zastąpią je ekrany ukraińskie (ЄРПН, ЄСВ, ПДВ, ПДФО).
 * Mapa: docs/ukraina/START.md.
 */
export const PL_ONLY_PATHS = [
  '/ksef',
  '/companies/zus',
  '/invoices/vat',
  '/pit-roczne',
  '/hr/deklaracje',
  '/hr/ppk-autozapis',
  '/hr/legalizacja',
  '/invoices/offers/przetargi',
  '/checklists',
] as const

/** Pełne adresy z parametrami, które też są tylko-PL (np. sekcja ZUS w rozliczeniu miesiąca). */
const PL_ONLY_HREFS = ['/rozliczenie?sekcja=zus'] as const

export function isPlOnlyPath(href: string): boolean {
  if ((PL_ONLY_HREFS as readonly string[]).includes(href)) return true
  const path = href.split('?')[0]
  return PL_ONLY_PATHS.some(p => path === p || path.startsWith(p + '/'))
}
