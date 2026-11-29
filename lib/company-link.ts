/**
 * Link z powiadomienia (push, e-mail, WhatsApp) prowadzi do konkretnej firmy: dopisujemy `?firma=<id>`,
 * a aplikacja po otwarciu przełącza się na tę firmę (lib/context.tsx), zamiast pokazać ostatnio otwartą.
 * Dostęp i tak sprawdza serwer; gdy ktoś nie ma dostępu do firmy z linku, widzi komunikat.
 */
export const COMPANY_LINK_PARAM = 'firma'

/** Dopisuje firmę do ścieżki albo pełnego adresu (zachowuje inne parametry i #kotwicę). */
export function withCompany(url: string, companyId: string | null | undefined): string {
  if (!companyId) return url
  const hashAt = url.indexOf('#')
  const base = hashAt >= 0 ? url.slice(0, hashAt) : url
  const hash = hashAt >= 0 ? url.slice(hashAt) : ''
  const [path, query = ''] = base.split('?')
  const params = new URLSearchParams(query)
  params.set(COMPANY_LINK_PARAM, companyId)
  return `${path}?${params.toString()}${hash}`
}

/** Odczytuje firmę z adresu i zwraca adres bez tego parametru (do history.replaceState). */
export function takeCompanyFromUrl(href: string): { companyId: string | null; cleanUrl: string } {
  const u = new URL(href)
  const companyId = u.searchParams.get(COMPANY_LINK_PARAM)
  if (!companyId) return { companyId: null, cleanUrl: href }
  u.searchParams.delete(COMPANY_LINK_PARAM)
  return { companyId, cleanUrl: `${u.pathname}${u.search}${u.hash}` }
}
