/**
 * Co store panelu trzyma w pamięci przeglądarki: tylko ostatnio wczytaną listę firm z serwera i role w nich, żeby panel
 * działał przy chwilowym błędzie /api/company. Dawniej zapisywał tu przy każdej zmianie wszystkie dane przykładowe
 * (audyt SEC-36). Wylogowanie usuwa ten wpis (lib/session-reset.ts).
 */
export const STORE_CACHE_KEY = 'superksiegowa_data'

type WithId = { id: string }
export interface StoreCache<C extends WithId, U extends WithId> {
  companies: C[]
  companyUsers: U[]
}

/** Zapis do przeglądarki: firmy z serwera, w których ktoś z tego urządzenia ma rolę; null = nie ma czego zapisywać. */
export function toStoreCache<C extends WithId, U extends WithId & { company_id: string }>(
  now: StoreCache<C, U>,
  samples: StoreCache<C, U>,
): string | null {
  const without = <T extends WithId>(list: T[], sample: T[]) => {
    const ids = new Set(sample.map(x => x.id))
    return list.filter(x => !ids.has(x.id))
  }
  const companyUsers = without(now.companyUsers, samples.companyUsers)
  const mine = new Set(companyUsers.map(u => u.company_id))
  const companies = without(now.companies, samples.companies).filter(c => mine.has(c.id))
  if (!companies.length) return null
  return JSON.stringify({ companies, companyUsers })
}

/** Odczyt; stary, pełny zapis też zadziała, ale bierzemy z niego tylko firmy i role. */
export function fromStoreCache<C extends WithId, U extends WithId>(raw: string | null): StoreCache<C, U> {
  const data = (raw ? JSON.parse(raw) : null) as Partial<StoreCache<C, U>> | null
  return {
    companies: Array.isArray(data?.companies) ? data.companies : [],
    companyUsers: Array.isArray(data?.companyUsers) ? data.companyUsers : [],
  }
}
