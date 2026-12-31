/**
 * Podpis Profilem Zaufanym jednym przyciskiem: pobranie pliku i od razu karta z podpis.gov.pl.
 *
 * Pliku nie da się wczytać na gov.pl za użytkownika: usługę, która to robi (Węzeł Podpisu), Ministerstwo Cyfryzacji
 * udostępnia tylko podmiotom publicznym (https://www.gov.pl/web/cyfryzacja/integracja-z-usluga-podpisu).
 */
export const PODPIS_ZAUFANY_URL = 'https://podpis.gov.pl/podpisz-dokument-elektronicznie/'

/**
 * Otwiera podpis.gov.pl w nowej karcie; wołaj po pobraniu pliku. Zwraca false, gdy karta się nie otworzyła – wtedy
 * użytkownik klika link „Otwórz gov.pl”. Na telefonie nie otwieramy sami: nowa karta zasłoniłaby pytanie
 * przeglądarki o zapisanie pliku.
 */
export function openSigner(url: string = PODPIS_ZAUFANY_URL): boolean {
  if (window.matchMedia?.('(pointer: coarse)').matches) return false
  const w = window.open(url, '_blank')
  if (!w) return false
  w.opener = null
  return true
}
