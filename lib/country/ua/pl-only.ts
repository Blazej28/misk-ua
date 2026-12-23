/**
 * Moduły tylko dla Polski, wyłączone w MiSK Україна: KSeF, ZUS, JPK_V7 i VAT-UE, PIT, PPK, przetargi BZP, checklisty JDG,
 * legalizacja pobytu w PL, lista płac wg ZUS/PIT, biała lista VAT, konto prywatne (rozliczenie polskiego PIT).
 * Strony i trasy API zatrzymuje proxy.ts (także przy wpisaniu adresu), menu ukrywa use-nav-model.tsx.
 * Zastąpią je ekrany ukraińskie (ЄРПН, ЄСВ, ПДВ, ПДФО). Mapa: docs/ukraina/START.md.
 */
export const PL_ONLY_PATHS = [
  '/integrations/ksef',
  '/ksef-auth',
  '/companies/zus',
  '/invoices/vat/informacje',
  '/pit-roczne',
  '/hr/deklaracje',
  '/hr/ppk-autozapis',
  '/hr/legalizacja',
  // Liczy polskie składki ZUS, zdrowotną i PIT; wróci z silnikiem ПДФО / ВЗ / ЄСВ
  '/hr/payroll',
  // Luka płacowa wg dyrektywy UE, płeć z numeru PESEL
  '/hr/stanowiska',
  // Wymiar 20/26 dni i zaległości wg Kodeksu pracy PL (w UA 24 dni kalendarzowe)
  '/hr/urlopy',
  '/prywatne',
  '/invoices/offers/przetargi',
  '/checklists',
] as const

/** Ukryte tylko pod dokładnym adresem: /ksef/[id] to karta faktury zakupu, potrzebna też w UA. */
export const PL_ONLY_EXACT_PATHS = ['/ksef'] as const

/** Pełne adresy z parametrami, które też są tylko-PL (np. sekcja ZUS w rozliczeniu miesiąca). */
const PL_ONLY_HREFS = ['/rozliczenie?sekcja=zus'] as const

/** Trasy API modułów tylko-PL. Lista i karta faktur zakupu (/api/ksef/invoices, /inbox, /refunds) zostają. */
export const PL_ONLY_API = [
  '/api/ksef/auth',
  '/api/ksef/credentials',
  '/api/ksef/diagnose',
  '/api/ksef/permissions',
  '/api/ksef/other-subjects',
  '/api/ksef/sync',
  '/api/ksef/inbox/sync',
  '/api/integrations/ksef',
  '/api/invoicing/ksef',
  '/api/invoicing/jpk/files',
  '/api/mf',
  '/api/office/zus',
  '/api/pit-roczne',
  '/api/vat-informacje',
  '/api/pit-prywatny',
  '/api/konto-prywatne',
  '/api/tenders',
  '/api/tax-form-analysis',
  '/api/whitelist',
  '/api/hr/payroll',
  '/api/hr/declarations',
  '/api/hr/ppk-autozapis',
  '/api/hr/pay-transparency',
  '/api/hr/vacations',
  '/api/hr/absences/sick-calc',
  '/api/hr/absences/read-zla',
  '/api/cron/ksef-sync',
  '/api/cron/ksef-xml',
  '/api/cron/pkd-check',
  '/api/cron/tenders',
] as const

export const PL_ONLY_MESSAGE = 'Ця функція працює лише в польській версії MiSK'

/**
 * Przełączniki elementów ekranu, które w wersji UA są ukryte. Typ `boolean`, żeby kod przenoszony z PL
 * nie zamieniał się w niedostępne gałęzie.
 */
export const KSEF_ENABLED: boolean = false
export const JPK_ENABLED: boolean = false
export const PRIVATE_ACCOUNT_ENABLED: boolean = false
/** Podział zwolnienia lekarskiego na 80% / 33 dni / ZUS i kody RSA */
export const PL_SICK_PAY_ENABLED: boolean = false
/** Paczka przelewów Elixir i biała lista VAT */
export const PL_TRANSFERS_ENABLED: boolean = false
/** Porównanie polskich form opodatkowania (skala, liniowy, ryczałt, CIT) */
export const PL_TAX_ANALYSIS_ENABLED: boolean = false

const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/')

export function isPlOnlyPath(href: string): boolean {
  if ((PL_ONLY_HREFS as readonly string[]).includes(href)) return true
  const path = href.split('?')[0].replace(/(.)\/$/, '$1')
  return (PL_ONLY_EXACT_PATHS as readonly string[]).includes(path) || PL_ONLY_PATHS.some(p => under(path, p))
}

export function isPlOnlyApi(path: string): boolean {
  return PL_ONLY_API.some(p => under(path.replace(/(.)\/$/, '$1'), p))
}
