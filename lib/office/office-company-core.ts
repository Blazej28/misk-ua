/**
 * Firma biura księgowej (Panel biura): własna firma biura, nie klient.
 * Rola w firmie nie wystarcza, żeby ją rozpoznać: księgowa, która dodała klienta w „Moi klienci”,
 * zostaje też Właścicielem firmy klienta. Dlatego firmę biura wybiera osoba (zapamiętane w przeglądarce),
 * a serwer wyłącza z list klientów tylko tę jedną firmę.
 * Czyste funkcje (testy: tests/office-company-core.test.ts).
 */

export interface Membership {
  company_id: string
  role: string
}

const OWNER_ROLES = ['company_owner', 'company_admin']
const ACCOUNTANT_ROLES = ['accountant', 'accountant_admin']

/** Firmy, które mogą być firmą biura: osoba jest w nich Właścicielem albo Administratorem. */
export function officeCandidates(memberships: Membership[]): string[] {
  return [...new Set(memberships.filter(m => OWNER_ROLES.includes(m.role)).map(m => m.company_id))]
}

/**
 * Która firma to biuro (wyłączana z klientów w czasie pracy, rentowności i licznikach).
 * - wybrana przez osobę (`requested`), jeśli jest w niej Właścicielem / Administratorem,
 * - bez wyboru: jedyna firma Właściciela, o ile osoba nie ma w niej roli księgowej i jest księgową gdzie indziej,
 * - w pozostałych przypadkach żadna (lepiej pokazać firmę jako klienta niż ukryć klienta).
 */
export function resolveOfficeCompany(memberships: Membership[], requested: string | null | undefined): string | null {
  const candidates = officeCandidates(memberships)
  if (requested) return candidates.includes(requested) ? requested : null
  if (candidates.length !== 1) return null
  const only = candidates[0]
  const accountantHere = memberships.some(m => m.company_id === only && ACCOUNTANT_ROLES.includes(m.role))
  const accountantElsewhere = memberships.some(m => m.company_id !== only && ACCOUNTANT_ROLES.includes(m.role))
  return !accountantHere && accountantElsewhere ? only : null
}

/** Czy osoba ma w którejś firmie rolę księgowej (rola konta bywa „client” – nie polegamy na niej). */
export function accountantRoleOf(memberships: Membership[]): 'accountant_admin' | 'accountant' | null {
  if (memberships.some(m => m.role === 'accountant_admin')) return 'accountant_admin'
  if (memberships.some(m => m.role === 'accountant')) return 'accountant'
  return null
}
