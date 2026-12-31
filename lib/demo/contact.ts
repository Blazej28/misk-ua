import { GUEST_LEAD_NAME, parseGuestContact } from '@/lib/demo/guest'
import { normalizeUaPhone } from '@/lib/country/ua/phone'

/**
 * Okienko „Porozmawiajmy o Twojej firmie” w demo: sprawdzenie formularza i to, co zapisujemy w demo_leads.
 * Lead nie zależy od firmy demo ani konta gościa (demo_leads.user_id → null po usunięciu), więc kontakt i opis
 * potrzeb zostają po skasowaniu nieużywanego demo.
 */
export const CALL_TIMES = {
  any: 'dowolnie (pon.–pt. 8–16)',
  morning: 'rano, 8–12',
  afternoon: 'po południu, 12–16',
} as const
export type CallTime = keyof typeof CALL_TIMES

export interface ContactRequest {
  name: string
  email: string | null
  phone: string | null
  needs: string
  callTime: CallTime
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
/** Imię trafia do tematu e-maila, więc bez znaków nowej linii. */
const line = (v: unknown, max: number) => str(v, max).replace(/\s+/g, ' ')

export function parseContactRequest(body: Record<string, unknown> | null): ContactRequest | { error: string } {
  if (!body) return { error: 'Brak danych' }
  const contact = parseGuestContact(str(body.contact, 200), normalizeUaPhone)
  if (!contact) return { error: 'Wpisz poprawny numer telefonu albo e-mail' }
  if (!contact.phone && !contact.email) return { error: 'Podaj numer telefonu albo e-mail' }
  if (body.consent !== true) return { error: 'Zaznacz zgodę na kontakt' }
  const callTime =
    typeof body.callTime === 'string' && Object.hasOwn(CALL_TIMES, body.callTime) ? (body.callTime as CallTime) : 'any'
  return { name: line(body.name, 120), ...contact, needs: str(body.needs, 3000), callTime }
}

export interface LeadRow {
  id: string
  name: string
  email: string
  phone: string | null
  demo_kind: string
  consent_contact: boolean
  personalization?: unknown
  source_user_id?: string | null
}

const entries = (lead: Pick<LeadRow, 'personalization'>) =>
  Array.isArray(lead.personalization) ? (lead.personalization as { needs?: unknown }[]) : []

/** Ostatni opis potrzeb z leada (żeby nie pytać drugi raz o to samo). */
export function lastNeeds(lead: Pick<LeadRow, 'personalization'> | null): string {
  const e = lead && [...entries(lead)].reverse().find(x => typeof x.needs === 'string' && x.needs)
  return e ? (e.needs as string) : ''
}

/** Okienko pokazuje się samo tylko gościom bez zostawionego kontaktu (nie osobom z prawdziwym kontem). */
export function shouldAskForContact(lead: LeadRow | null): boolean {
  return !!lead && !lead.source_user_id && !(lead.consent_contact && (lead.phone || lead.email))
}

/** Zmiana leada po wysłaniu okienka: kontakt, zgoda, znowu „Nowy” i wpis z opisem potrzeb. */
export function contactPatch(lead: LeadRow, r: ContactRequest, now: string): Record<string, unknown> {
  const placeholder = lead.name === GUEST_LEAD_NAME || lead.name === lead.email || lead.name === lead.phone
  const fallback = r.phone ?? r.email!
  return {
    name: r.name || (placeholder ? fallback : lead.name),
    email: r.email ?? lead.email,
    phone: r.phone ?? lead.phone,
    consent_contact: true,
    status: 'new',
    last_seen_at: now,
    personalization: [
      ...entries(lead),
      {
        at: now,
        needs: r.needs,
        features: [],
        missing: [],
        color: null,
        color_words: null,
        call: CALL_TIMES[r.callTime],
      },
    ].slice(-20),
  }
}
