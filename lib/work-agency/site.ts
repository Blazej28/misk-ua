import { APP_LOCALE } from '@/lib/country'
import type { Order } from './core'

/** Dane agencji dla jej własnej strony – część czysta: typy, identyfikator, widoczność ogłoszeń i sprawdzenie formularzy. */

export interface AgencySite {
  /** Identyfikator agencji we fragmencie na jej stronie */
  slug: string
  name: string
  headline: string | null
  about: string | null
  phone: string | null
  whatsapp: string | null
  email: string | null
  address: string | null
  hours: string | null
  color: string
  logo_data: string | null
  /** Gdzie wysyłać e-mail o nowym zgłoszeniu (puste = adres ze strony) */
  notify_email: string | null
  site_key: string
  /** Fragment do wklejenia na własnej stronie (lib/work-agency/embed.ts) */
  embed: boolean
  embed_config: unknown
  embed_host: string | null
  embed_seen_at: string | null
  /** Własna strona agencji pobrana do MiSK (lib/work-agency/own-site.ts) */
  own_url: string | null
  own_code: string
  own_verified_at: string | null
  own_edits: unknown
}

export interface AgencyJob {
  id: string
  order_id: string | null
  title: string
  city: string | null
  pay: string | null
  start_text: string | null
  description: string | null
  temp: boolean
  published: boolean
  expires_on: string | null
}

export interface SiteData {
  site: AgencySite | null
  jobs: AgencyJob[]
  /** Nazwa firmy z danych firmy (administrator danych na stronie) */
  company: string
}

export const SITE_SOURCE = 'Strona internetowa'
export const DEFAULT_COLOR = '#0f766e'

export const isSlug = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(v)

/** „Tashir Praca & Spółka” → „tashir-praca-spolka” */
export const toSlug = (v: string) =>
  v
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '')

/** Identyfikator z nazwy agencji; `suffix`, gdy sam jest już zajęty. */
export const slugFor = (name: string, suffix = '') => {
  const s = [
    toSlug(name)
      .slice(0, suffix ? 39 - suffix.length : 40)
      .replace(/-+$/, ''),
    suffix,
  ]
    .filter(Boolean)
    .join('-')
  return isSlug(s) ? s : ['agencja', s].filter(Boolean).join('-')
}

/** Dlaczego ogłoszenia nie widać na stronie (null = widać). */
export function jobHidden(
  j: Pick<AgencyJob, 'published' | 'expires_on' | 'order_id'>,
  orders: Pick<Order, 'id' | 'status'>[],
  krazNumber: string | null,
  today: string,
): string | null {
  if (!j.published) return 'wyłączone'
  if (j.expires_on && j.expires_on < today) return 'minął termin'
  const o = j.order_id && orders.find(x => x.id === j.order_id)
  if (o && (o.status === 'closed' || o.status === 'lost')) return 'zamówienie zakończone'
  if (!krazNumber) return 'czeka na numer KRAZ'
  return null
}

const money = (n: number) => n.toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })

/** Szkic ogłoszenia z zamówienia (bez nazwy klienta i jego stawki). */
export const jobFromOrder = (o: Order) => ({
  order_id: o.id,
  title: o.job,
  city: o.city ?? '',
  pay: o.worker_rate !== null ? `${money(o.worker_rate)} грн brutto za godzinę` : '',
  start_text: o.start_date ? `od ${o.start_date.split('-').reverse().join('.')}` : '',
  temp: o.service === 'temp',
})

export type Submission =
  | {
      kind: 'candidate'
      name: string
      phone: string
      contact_via: string | null
      email: string | null
      citizenship: string | null
      city: string | null
      job: string | null
      job_id: string | null
      message: string | null
    }
  | {
      kind: 'company'
      company: string
      name: string
      phone: string
      email: string | null
      job: string
      city: string | null
      headcount: number
      message: string | null
    }

/** Formularz ze strony: kandydat albo firma. Pole-pułapka „website” wypełniają tylko automaty. */
export function parseSubmission(b: Record<string, unknown>): Submission | { error: string } | { spam: true } {
  const t = (v: unknown, max: number) =>
    (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '') || null
  if (t(b.website, 200)) return { spam: true }
  if (b.consent !== true) return { error: 'consent' }
  const name = t(b.name, 200)
  const phone = t(b.phone, 40)
  if (!name) return { error: 'name' }
  if (!phone || phone.replace(/\D/g, '').length < 7) return { error: 'phone' }
  const email = t(b.email, 200)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'email' }
  const common = {
    name,
    phone,
    email,
    city: t(b.city, 120),
    message: typeof b.message === 'string' ? b.message.trim().slice(0, 1500) || null : null,
  }
  if (b.kind === 'company') {
    const company = t(b.company, 200)
    const job = t(b.job, 200)
    const headcount = Math.trunc(Number(b.headcount ?? 1))
    if (!company) return { error: 'company' }
    if (!job) return { error: 'job' }
    if (!(headcount >= 1 && headcount <= 9999)) return { error: 'headcount' }
    return { kind: 'company', ...common, company, job, headcount }
  }
  if (b.kind !== 'candidate') return { error: 'kind' }
  const citizenship = t(b.citizenship, 2)
  return {
    kind: 'candidate',
    ...common,
    contact_via: ['phone', 'whatsapp', 'viber', 'telegram'].includes(String(b.contact_via))
      ? String(b.contact_via)
      : null,
    citizenship: citizenship && /^[A-Z]{2}$/.test(citizenship) ? citizenship : null,
    job: t(b.job, 200),
    job_id: t(b.job_id, 36),
  }
}

export const SUBMIT_ERRORS: Record<string, string> = {
  consent: 'Zaznacz zgodę na użycie danych.',
  name: 'Wpisz imię i nazwisko.',
  phone: 'Wpisz numer telefonu.',
  email: 'Sprawdź adres e-mail.',
  company: 'Wpisz nazwę firmy.',
  job: 'Wpisz, kogo szukasz.',
  headcount: 'Wpisz, ile osób potrzebujesz.',
  kind: 'Nieznany formularz.',
}
