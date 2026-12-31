/**
 * Firma „MiSK” (scripts/412-firma-misk.sql) – miejsce pracy właściciela programu w przełączniku firm.
 * Po jej wybraniu menu pokazuje tylko sprawy programu: klienci i biura, pakiety i faktury, koszty i marże,
 * stawki, poczta kontakt@ i panel superadmina. Firma nie jest klientem MiSK (bez promocji, pakietów, faktur).
 */
export const MISK_PLATFORM_COMPANY_ID = 'misk-platform'

/** Skrzynka firmy MiSK w Poczcie: kontakt@pl.misk.work (tu przekierowujemy kontakt@mojasuperksiegowa.pl). */
export const MISK_PLATFORM_INBOX_TOKEN = 'kontakt'
/** Poprzedni adres skrzynki (misk-kontakt@…, do 17.12.2026) – działa dalej jako alias, patrz INBOX_TOKEN_ALIASES. */
export const MISK_PLATFORM_OLD_INBOX_TOKEN = 'misk-kontakt'

export const isMiskPlatformCompany = (id: string | null | undefined): boolean => id === MISK_PLATFORM_COMPANY_ID

/**
 * Ekrany panelu, które widzi obsługa programu MiSK (bez roli superadmina): fakturowanie firm, stawki,
 * zużycie, koszty i opłaty biur – bez danych firm. Resztę panelu widzi tylko superadmin.
 */
export const SERVICE_PATHS = [
  '/nimda/obsluga',
  '/nimda/rozliczenia',
  '/nimda/zuzycie-firm',
  '/nimda/koszt-miski',
  '/nimda/prowizja-biur',
]
export const isServicePath = (p: string | null | undefined): boolean =>
  !!p && SERVICE_PATHS.some(s => p === s || p.startsWith(s + '/') || p.startsWith(s + '?'))

/** Ekrany firmy „MiSK” w jasnym panelu (/misk/…): mają sens tylko, gdy w przełączniku wybrana jest firma MiSK. */
export const isPlatformProgramPath = (p: string | null | undefined): boolean =>
  !!p && (p === '/misk' || p.startsWith('/misk/') || p.startsWith('/misk?'))

/**
 * Co zrobić na ekranie /misk/…, gdy wybrana firma nie jest firmą „MiSK”:
 * - 'leave'  – użytkownik przełączył firmę będąc na ekranie programu → wyjście do panelu wybranej firmy
 *              (inaczej nagłówek pokazuje nową firmę, a strona dalej dane programu – mylące i niebezpieczne),
 * - 'switch' – wejście na ekran programu z linku przy innej firmie → przełącz na firmę MiSK, jeśli ją ma,
 * - 'block'  – inna firma i brak firmy MiSK na liście → nie pokazuj ekranu programu,
 * - 'ok'     – wybrana jest firma MiSK (albo firmy jeszcze się ładują).
 */
export function platformRouteAction(
  prevCompanyId: string | null | undefined,
  active: { id: string; is_platform?: boolean | null } | null | undefined,
  companies: { id: string; is_platform?: boolean | null }[],
): 'ok' | 'leave' | 'switch' | 'block' {
  if (!active || active.is_platform) return 'ok'
  if (prevCompanyId && prevCompanyId !== active.id) return 'leave'
  return companies.some(c => c.is_platform) ? 'switch' : 'block'
}
