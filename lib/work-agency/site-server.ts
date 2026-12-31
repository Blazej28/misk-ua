import { randomBytes, timingSafeEqual } from 'node:crypto'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { notificationEmailHtml } from '@/lib/email/brand-layout'
import { COUNTRIES, countryByCode } from '@/lib/hr/legalization/data'
import { moduleFlags } from '@/lib/modules'
import { allRows } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isDate, str, todayLocal } from '@/lib/vehicle-history/core'
import type { Order } from './core'
import { agencyKey, ofAgency, type Agency } from './scope'
import { orderIn } from './server'
import { embedConfig, fieldsError } from './embed'
import { hostKey, ownEdits, ownStart } from './own-site'
import {
  isSlug,
  jobHidden,
  SITE_SOURCE,
  slugFor,
  type AgencyJob,
  type AgencySite,
  type SiteData,
  type Submission,
} from './site'

/** Dane, ogłoszenia i zgłoszenia agencji dla jej własnej strony – zapis z programu i odczyt publiczny (tylko serwer, service_role). */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }
type Body = Record<string, unknown>
const now = () => new Date().toISOString()

const SITE_COLS =
  'slug, name, headline, about, phone, whatsapp, email, address, hours, color, logo_data, notify_email, site_key, embed, embed_config, embed_host, embed_seen_at, own_url, own_code, own_verified_at, own_edits'
const JOB_COLS = 'id, order_id, title, city, pay, start_text, description, temp, published, expires_on'

const jobsOf = (companyId: string, agency: Pick<Agency, 'id'>) =>
  allRows(
    ofAgency(db().from('agency_jobs').select(JOB_COLS).eq('company_id', companyId), agency).order('created_at', {
      ascending: false,
    }),
  )

export async function loadSite(companyId: string, agency: Agency): Promise<R<SiteData>> {
  const [site, jobs, company] = await Promise.all([
    ofAgency(db().from('agency_sites').select(SITE_COLS).eq('company_id', companyId), agency).maybeSingle(),
    jobsOf(companyId, agency),
    db().from('companies').select('name').eq('id', companyId).maybeSingle(),
  ])
  const e = site.error ?? jobs.error ?? company.error
  if (e) return { error: e.message }
  return {
    site: site.data as unknown as AgencySite | null,
    jobs: (jobs.data ?? []) as unknown as AgencyJob[],
    company: (company.data as { name?: string } | null)?.name ?? '',
  }
}

const mail = (v: string | null) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)

export async function saveSite(companyId: string, agency: Agency, b: Body, userId: string): Promise<R<AgencySite>> {
  const { data: old, error } = await ofAgency(
    db().from('agency_sites').select(SITE_COLS).eq('company_id', companyId),
    agency,
  ).maybeSingle()
  if (error) return { error: error.message }
  const next = { ...((old as unknown as AgencySite | null) ?? {}) } as Partial<AgencySite>
  for (const [k, max] of [
    ['name', 120],
    ['headline', 200],
    ['about', 4000],
    ['phone', 40],
    ['whatsapp', 40],
    ['email', 200],
    ['address', 200],
    ['hours', 200],
    ['notify_email', 200],
  ] as const)
    if (k in b) next[k] = str(b[k], max) as string
  if ('slug' in b) next.slug = String(b.slug ?? '').trim()
  if ('color' in b) next.color = String(b.color ?? '').toLowerCase()
  if ('logo_data' in b) next.logo_data = (b.logo_data as string | null) || null
  if ('embed' in b) next.embed = b.embed === true
  if ('embed_config' in b) {
    const bad = fieldsError(b.embed_config)
    if (bad) return { error: bad }
    next.embed_config = embedConfig(b.embed_config)
  }
  if ('own_url' in b) {
    const url = ownStart(b.own_url)
    if (!url) return { error: 'Sprawdź adres swojej strony. Wpisz go tak: agencja.pl' }
    // Inna strona = nowe potwierdzenie, a stare zmiany tekstów jej nie dotyczą
    if (!next.own_url || hostKey(new URL(next.own_url).hostname) !== hostKey(new URL(url).hostname)) {
      next.own_verified_at = null
      next.own_edits = []
    }
    next.own_url = url
  }
  if ('own_edits' in b) {
    if (!next.own_verified_at) return { error: 'Najpierw potwierdź, że to Twoja strona.' }
    next.own_edits = ownEdits(b.own_edits)
  }
  if (!next.name) return { error: 'Wpisz nazwę agencji.' }
  // Identyfikator agencji w wklejanym fragmencie: raz z nazwy, potem się nie zmienia
  const made = !next.slug
  if (made) next.slug = slugFor(next.name)
  if (!isSlug(next.slug))
    return { error: 'Identyfikator może mieć od 3 do 40 znaków: małe litery bez polskich znaków, cyfry i myślniki.' }
  if (next.color && !/^#[0-9a-f]{6}$/.test(next.color)) return { error: 'Wybierz kolor.' }
  if (!mail(next.email ?? null) || !mail(next.notify_email ?? null)) return { error: 'Sprawdź adres e-mail.' }
  if (
    next.logo_data &&
    (next.logo_data.length > 700_000 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(next.logo_data))
  )
    return { error: 'Logo musi być obrazkiem PNG, JPG albo WebP.' }
  if (next.embed && !next.phone && !next.email)
    return { error: 'Przed włączeniem fragmentu wpisz telefon albo e-mail w „Dane agencji”.' }
  const write = () =>
    db()
      .from('agency_sites')
      .upsert(
        { ...next, company_id: companyId, agency_id: agency.id, updated_by: userId, updated_at: now() },
        { onConflict: 'company_id,agency_id' },
      )
      .select(SITE_COLS)
      .single()
  let { data, error: e } = await write()
  if (e?.code === '23505' && made) {
    next.slug = slugFor(next.name, randomBytes(3).toString('hex'))
    ;({ data, error: e } = await write())
  }
  if (e) return { error: e.code === '23505' ? 'Ten identyfikator jest już zajęty.' : e.message }
  return data as unknown as AgencySite
}

export async function saveJob(
  companyId: string,
  agency: Agency,
  b: Body,
  userId: string,
  id?: string,
): Promise<R<AgencyJob>> {
  const f: Body = {}
  for (const [k, max] of [
    ['title', 200],
    ['city', 120],
    ['pay', 120],
    ['start_text', 120],
    ['description', 4000],
  ] as const)
    if (k in b) f[k] = str(b[k], max)
  if ((!id || 'title' in b) && !f.title) return { error: 'Wpisz tytuł ogłoszenia.' }
  for (const k of ['temp', 'published'] as const) if (k in b) f[k] = b[k] === true
  if ('expires_on' in b) {
    if (b.expires_on && !isDate(b.expires_on)) return { error: 'Sprawdź datę.' }
    f.expires_on = b.expires_on || null
  }
  if ('order_id' in b) {
    if (b.order_id && !(await orderIn(companyId, agency, b.order_id))) return { error: 'Nie znaleziono zamówienia.' }
    f.order_id = b.order_id || null
  }
  const q = id
    ? db()
        .from('agency_jobs')
        .update({ ...f, updated_at: now() })
        .eq('company_id', companyId)
        .eq('id', id)
    : db()
        .from('agency_jobs')
        .insert({ ...f, agency_id: agency.id, company_id: companyId, created_by: userId })
  const { data, error } = await q.select(JOB_COLS).single()
  return error ? { error: error.message } : (data as unknown as AgencyJob)
}

export async function deleteJob(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { error } = await db().from('agency_jobs').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: error.message } : { ok: true }
}

/* ---------- część publiczna ---------- */

export interface PublicJob {
  id: string
  title: string
  city: string | null
  pay: string | null
  start: string | null
  description: string | null
  temp: boolean
}
export interface PublicSite {
  company_id: string
  /** Agencja firmy; null = pierwsza */
  agency_id: string | null
  site: AgencySite
  company: string
  company_address: string
  kraz_number: string | null
  jobs: PublicJob[]
}

/** Dane agencji po identyfikatorze; null, gdy nie istnieje albo moduł jest wyłączony. `site.embed` albo klucz sprawdza wywołujący. */
export async function publicSite(slug: string): Promise<PublicSite | null> {
  if (!isSlug(slug)) return null
  const { data } = await db()
    .from('agency_sites')
    .select(`company_id, agency_id, ${SITE_COLS}`)
    .eq('slug', slug)
    .maybeSingle()
  if (!data) return null
  const { company_id, agency_id, ...site } = data as unknown as AgencySite &
    Pick<PublicSite, 'company_id' | 'agency_id'>
  const [jobs, orders, settings, company] = await Promise.all([
    jobsOf(company_id, { id: agency_id }),
    allRows(db().from('agency_orders').select('id, status').eq('company_id', company_id).order('id')),
    db().from('agency_settings').select('kraz_number').eq('company_id', company_id).maybeSingle(),
    db()
      .from('companies')
      .select('name, street, address, postal_code, city, disabled_modules')
      .eq('id', company_id)
      .maybeSingle(),
  ])
  const c = company.data as Record<'name' | 'street' | 'address' | 'postal_code' | 'city', string | null> & {
    disabled_modules: string[] | null
  }
  if (!c || jobs.error || orders.error || settings.error || !moduleFlags(c.disabled_modules).work_agency) return null
  const kraz_number = (settings.data as { kraz_number: string | null } | null)?.kraz_number ?? null
  const today = todayLocal()
  return {
    company_id,
    agency_id,
    site,
    company: c.name ?? site.name,
    company_address: [c.street || c.address, [c.postal_code, c.city].filter(Boolean).join(' ')]
      .filter(Boolean)
      .join(', '),
    kraz_number,
    jobs: ((jobs.data ?? []) as unknown as AgencyJob[])
      .filter(j => !jobHidden(j, (orders.data ?? []) as unknown as Order[], kraz_number, today))
      .map(j => ({
        id: j.id,
        title: j.title,
        city: j.city,
        pay: j.pay,
        start: j.start_text,
        description: j.description,
        temp: j.temp,
      })),
  }
}

/** Kraje do pola „Obywatelstwo” w języku strony. */
export function siteCountries(lang: string): { code: string; name: string }[] {
  const names = new Intl.DisplayNames([lang], { type: 'region' })
  return ['UA', ...COUNTRIES.map(c => c.code)]
    .map(code => ({ code, name: names.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, lang))
}

/** Administrator danych w informacji pod formularzem. */
export const siteController = (p: PublicSite) =>
  [p.company, p.site.address || p.company_address, p.site.email || p.site.phone].filter(Boolean).join(', ')

/** Na jakiej stronie działa fragment (zapis najwyżej co 10 minut dla tej samej strony). */
export async function markEmbedSeen(p: PublicSite, origin: string | null, ownHost: string | null): Promise<void> {
  let host: string
  try {
    host = new URL(origin ?? '').host.toLowerCase().slice(0, 200)
  } catch {
    return
  }
  if (!host || host === ownHost?.toLowerCase()) return
  const last = p.site.embed_seen_at ? Date.parse(p.site.embed_seen_at) : 0
  if (p.site.embed_host === host && Date.now() - last < 10 * 60_000) return
  const { error } = await db()
    .from('agency_sites')
    .update({ embed_host: host, embed_seen_at: now() })
    .eq('slug', p.site.slug)
  if (error) console.error('[agencja] fragment:', error.message)
}

export function keyMatches(site: AgencySite, key: string | null): boolean {
  // Długość w bajtach: przy polskich literach w kluczu timingSafeEqual rzuciłby wyjątek
  const [a, b] = [Buffer.from(key ?? ''), Buffer.from(site.site_key)]
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b)
}

/** Zapis zgłoszenia: kandydat do „Kandydatów”, firma do „Firmy i zamówienia”. */
export async function saveSubmission(p: PublicSite, s: Submission): Promise<R<{ ok: true }>> {
  const { company_id, agency_id } = p
  if (s.kind === 'company') {
    const { error } = await db()
      .from('agency_orders')
      .insert({
        company_id,
        agency_id,
        client_name: s.company,
        contact_name: s.name,
        phone: s.phone,
        email: s.email,
        job: s.job,
        city: s.city,
        headcount: s.headcount,
        notes: [`Zgłoszenie: ${SITE_SOURCE.toLowerCase()}`, s.message].filter(Boolean).join('\n'),
      })
    return error ? { error: error.message } : { ok: true }
  }
  let order_id: string | null = null
  const shown = p.jobs.find(j => j.id === s.job_id)
  if (shown) {
    const { data } = await db().from('agency_jobs').select('order_id').eq('id', shown.id).maybeSingle()
    order_id = (data as { order_id: string | null } | null)?.order_id ?? null
  }
  const known = s.citizenship === 'UA' || countryByCode(s.citizenship)
  const { error } = await db()
    .from('agency_candidates')
    .insert({
      company_id,
      agency_id,
      name: s.name,
      phone: s.phone,
      email: s.email,
      contact_via: s.contact_via,
      citizenship: known ? s.citizenship : null,
      job: shown?.title ?? s.job,
      city: s.city,
      source: SITE_SOURCE,
      consent_on: todayLocal(),
      order_id,
      notes: s.message,
    })
  return error ? { error: error.message } : { ok: true }
}

/** Dzwonek dla właścicieli i e-mail na adres agencji. Błąd powiadomienia nie cofa zgłoszenia. */
export async function notifySubmission(p: PublicSite, s: Submission): Promise<void> {
  const { data } = await db()
    .from('company_users')
    .select('users:user_id (id, email)')
    .eq('company_id', p.company_id)
    .in('role', ['company_owner', 'company_admin'])
  const people = ((data ?? []) as unknown as { users: { id: string; email: string | null } | null }[]).flatMap(r =>
    r.users ? [r.users] : [],
  )
  const link = `/agencja-pracy?tab=${s.kind === 'company' ? 'zamowienia' : 'kandydaci'}&agencja=${agencyKey({ id: p.agency_id })}`
  const title = s.kind === 'company' ? `Firma szuka ludzi: ${s.company}` : `Nowy kandydat: ${s.name}`
  const what =
    s.kind === 'company'
      ? `${s.name} (${s.company}) szuka: ${s.job}, osób: ${s.headcount}.`
      : `${s.name} szuka pracy${s.job ? `: ${s.job}` : ''}.`
  const body = [what, `Telefon: ${s.phone}`, s.email && `E-mail: ${s.email}`, s.message].filter(Boolean).join('\n')
  if (people.length) {
    const { error } = await db()
      .from('client_notifications')
      .insert(
        [...new Set(people.map(u => u.id))].map(id => ({
          company_id: p.company_id,
          user_id: id,
          assigned_to: id,
          title,
          body: what,
          type: 'system',
          status: 'unread',
          metadata: { link },
        })),
      )
    if (error) console.error('[agencja] dzwonek:', error.message)
  }
  const to = p.site.notify_email ?? p.site.email
  const list = to ? [to] : [...new Set(people.flatMap(u => (u.email ? [u.email] : [])))]
  if (!list.length || !emailConfigured()) return
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://pl.misk.work').replace(/\/$/, '')
  const r = await sendEmail({
    to: list,
    replyTo: s.email,
    subject: `${title} (strona ${p.site.name})`,
    text: body,
    html: notificationEmailHtml(title, body, { label: 'Otwórz w MiSK', url: `${base}${link}` }),
  })
  if ('error' in r) console.error('[agencja] e-mail:', r.error)
}
