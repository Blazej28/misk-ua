import { getMailAccess, listMailAccounts } from '@/lib/mail/accounts'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/fetch-all'
import {
  DEFAULT_DAILY_LIMIT,
  DEFAULT_TEMPLATES,
  MAX_CONTACTS,
  MAX_DAILY_LIMIT,
  MAX_IMPORT_ROWS,
  cleanEmail,
  fillSender,
  localParts,
  queueBlock,
  templateProblem,
  type ContactStatus,
  type ImportRow,
  type MailingTemplate,
} from './core'

/** Lista mailingowa: odczyt i zmiany w bazie (bez wysyłki – ta jest w run.ts). */

export const mdb = () => createServiceRoleClient()

export class MailingError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
export const must = <T>(r: { data: T; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

export interface SettingsRow {
  company_id: string
  active: boolean
  account_id: string | null
  user_id: string | null
  daily_limit: number
  ask_template_id: string | null
  offer_template_id: string | null
  inbox_checked_at: string | null
  last_run_at: string | null
  last_error: string | null
}
export interface ContactRow {
  id: string
  company_id: string
  email: string
  name: string | null
  city: string | null
  source: string | null
  note: string | null
  status: ContactStatus
  consent_at: string | null
  consent_text: string | null
  reply_folder: string | null
  reply_ref: string | null
  last_sent_at: string | null
  claimed_at: string | null
  at_own_risk_by: string | null
  last_error: string | null
  created_at: string
  updated_at: string
}

const chunks = <T>(a: T[], n = 100) =>
  Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

async function contactsOf(companyId: string): Promise<ContactRow[]> {
  const r = await allRows<ContactRow>(
    mdb().from('mailing_contacts').select('*').eq('company_id', companyId).order('created_at', { ascending: true }),
  )
  if (r.error) throw r.error
  return r.data
}

/** Co było z adresem wcześniej – z historii, więc także po usunięciu go z listy. */
async function historyOf(companyId: string) {
  const r = await allRows<{ email: string; direction: string; kind: string; status: string }>(
    mdb().from('mailing_messages').select('id, email, direction, kind, status').eq('company_id', companyId),
  )
  if (r.error) throw r.error
  const sent = new Set<string>()
  const refused = new Set<string>()
  const bounced = new Set<string>()
  for (const m of r.data) {
    if (m.direction === 'out' && m.status !== 'failed') sent.add(m.email)
    if (m.kind === 'no') refused.add(m.email)
    if (m.kind === 'bounce') bounced.add(m.email)
  }
  return { sent, refused, bounced }
}

/** Zablokowane adresy z powodem: prośba firmy (data i treść) albo ręczna blokada; także te bez wiersza na liście. */
async function blockedOf(companyId: string, contacts: ContactRow[]) {
  const r = await allRows<{ email: string; body: string | null; user_id: string | null; created_at: string }>(
    mdb()
      .from('mailing_messages')
      .select('id, email, body, user_id, created_at')
      .eq('company_id', companyId)
      .eq('kind', 'no'),
  )
  if (r.error) throw r.error
  const names = new Map(contacts.map(c => [c.email, c.name]))
  const out = new Map<
    string,
    { email: string; name: string | null; at: string; text: string | null; byHand: boolean }
  >()
  for (const m of r.data) {
    const old = out.get(m.email)
    // Własne słowa firmy są ważniejsze niż wpis ręczny, a z kilku próśb pokazujemy ostatnią
    if (old && (old.byHand === !!m.user_id ? old.at >= m.created_at : !old.byHand)) continue
    out.set(m.email, {
      email: m.email,
      name: names.get(m.email) ?? null,
      at: m.created_at,
      text: m.body?.trim().slice(0, 300) || null,
      byHand: !!m.user_id,
    })
  }
  for (const c of contacts)
    if (c.status === 'refused' && !out.has(c.email))
      out.set(c.email, { email: c.email, name: c.name, at: c.updated_at, text: null, byHand: true })
  return [...out.values()].sort((a, b) => b.at.localeCompare(a.at))
}

/** Ręczna blokada też ma ślad w historii: na niej stoi blokada adresu dodanego ponownie. */
async function recordBlocks(userId: string, companyId: string, contacts: { id: string | null; email: string }[]) {
  for (const part of chunks(contacts))
    must(
      await mdb()
        .from('mailing_messages')
        .insert(
          part.map(c => ({
            company_id: companyId,
            contact_id: c.id,
            email: c.email,
            direction: 'in',
            kind: 'no',
            status: 'received',
            user_id: userId,
          })),
        )
        .select('id'),
    )
}

export async function templatesOf(companyId: string): Promise<MailingTemplate[]> {
  return (must(
    await mdb()
      .from('mailing_templates')
      .select('id, kind, name, subject, body')
      .eq('company_id', companyId)
      // Najpierw pytanie o zgodę: domyślne szablony mają ten sam created_at, a id jest losowe
      .order('kind')
      .order('created_at')
      .order('id'),
  ) ?? []) as MailingTemplate[]
}

export async function sentToday(companyId: string, now = new Date()): Promise<number> {
  const today = localParts(now).date
  const rows = must(
    await mdb()
      .from('mailing_messages')
      .select('created_at')
      .eq('company_id', companyId)
      .eq('direction', 'out')
      // Ręczne odpowiedzi (kind = other) nie zabierają miejsca w dziennym limicie
      .in('kind', ['ask', 'offer'])
      .in('status', ['sent', 'sending'])
      .gte('created_at', new Date(now.getTime() - 26 * 3600_000).toISOString())
      .limit(1000),
  ) as { created_at: string }[]
  return rows.filter(r => localParts(new Date(r.created_at)).date === today).length
}

/** Kto podpisuje maile: ta sama osoba i nazwa co przy wysyłce (run.ts), żeby ekran pokazywał prawdziwy tekst. */
async function senderOf(userId: string, companyId: string, s: SettingsRow | null, accountId: string | undefined) {
  const [company, user] = await Promise.all([
    mdb().from('companies').select('name').eq('id', companyId).maybeSingle(),
    mdb().from('users').select('name').eq('id', userId).maybeSingle(),
  ])
  const companyName = String(must(company)?.name ?? '')
  const access =
    s?.account_id && s.user_id
      ? await getMailAccess(s.user_id, s.account_id).catch(() => null)
      : accountId
        ? await getMailAccess(userId, accountId).catch(() => null)
        : null
  return { name: access?.senderName || String(must(user)?.name ?? '') || companyName, company: companyName }
}

export async function mailingState(userId: string, companyId: string) {
  const [settings, stored, contacts, history, accounts, today] = await Promise.all([
    mdb().from('mailing_settings').select('*').eq('company_id', companyId).maybeSingle(),
    templatesOf(companyId),
    contactsOf(companyId),
    historyOf(companyId),
    listMailAccounts(userId, 'company', companyId),
    sentToday(companyId),
  ])
  const s = must(settings) as SettingsRow | null
  const blocked = await blockedOf(companyId, contacts)
  let templates = stored
  if (!templates.length) {
    must(
      await mdb()
        .from('mailing_templates')
        .insert(DEFAULT_TEMPLATES.map(t => ({ ...t, company_id: companyId })))
        .select('id'),
    )
    templates = await templatesOf(companyId)
  }
  const usable = accounts.filter(a => !a.read_only)
  const sender = await senderOf(userId, companyId, s, usable[0]?.id)
  return {
    sender,
    settings: {
      active: !!s?.active,
      accountId: s?.account_id ?? null,
      dailyLimit: s?.daily_limit ?? DEFAULT_DAILY_LIMIT,
      askTemplateId: s?.ask_template_id ?? templates.find(t => t.kind === 'ask')?.id ?? null,
      offerTemplateId: s?.offer_template_id ?? templates.find(t => t.kind === 'offer')?.id ?? null,
      lastRunAt: s?.last_run_at ?? null,
      lastError: s?.last_error ?? null,
    },
    templates: templates.map(t => ({ ...fillSender(t, sender), problem: templateProblem(t) })),
    accounts: usable.map(a => ({ id: a.id, email: a.email })),
    sentToday: today,
    blocked,
    contacts: contacts.map(c => ({
      id: c.id,
      email: c.email,
      name: c.name,
      city: c.city,
      source: c.source,
      note: c.note,
      status: history.refused.has(c.email) ? ('refused' as const) : c.status,
      consent: !!c.consent_at,
      lastSentAt: c.last_sent_at,
      error: c.last_error,
      sentBefore: history.sent.has(c.email),
      block: queueBlock({ status: c.status, source: c.source, consentAt: c.consent_at }, history.sent.has(c.email)),
    })),
  }
}
export type MailingState = Awaited<ReturnType<typeof mailingState>>

/** Po adresie, nie po wierszu listy: zablokowany adres mógł już zniknąć z listy. */
export async function mailingHistory(companyId: string, email: string | null) {
  let q = mdb()
    .from('mailing_messages')
    .select('id, email, direction, kind, subject, body, status, error, at_own_risk, user_id, created_at')
    .eq('company_id', companyId)
  if (email) q = q.eq('email', email)
  return must(await q.order('created_at', { ascending: false }).limit(300)) ?? []
}

export async function importContacts(userId: string, companyId: string, input: unknown) {
  if (!Array.isArray(input) || !input.length) throw new MailingError('Nie znalazłem adresów e-mail')
  if (input.length > MAX_IMPORT_ROWS) throw new MailingError(`Najwyżej ${MAX_IMPORT_ROWS} adresów naraz`)
  const str = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)
  const rows = new Map<string, ImportRow>()
  for (const r of input as Record<string, unknown>[]) {
    const email = cleanEmail(r?.email)
    if (email && !rows.has(email))
      rows.set(email, {
        email,
        name: str(r.name, 200),
        city: str(r.city, 100),
        source: str(r.source, 300),
        note: str(r.note, 500),
        consent: r.consent === 'yes' || r.consent === 'no' ? r.consent : null,
        consentText: str(r.consentText, 500),
      })
  }
  const [existing, history] = await Promise.all([contactsOf(companyId), historyOf(companyId)])
  const byEmail = new Map(existing.map(c => [c.email, c]))
  const now = new Date().toISOString()
  const fresh = [...rows.values()].filter(r => !byEmail.has(r.email))
  const isBlocked = (r: ImportRow) =>
    r.consent === 'no' || history.refused.has(r.email) || byEmail.get(r.email)?.status === 'refused'
  if (existing.length + fresh.length > MAX_CONTACTS) throw new MailingError(`Lista mieści do ${MAX_CONTACTS} adresów`)
  // Zgoda z pliku liczy się tylko z opisem, skąd jest: trzeba umieć ją wykazać
  const consentOk = (r: ImportRow) => r.consent === 'yes' && !!r.consentText
  // Kolejność jak w pliku: każdy następny adres o milisekundę później
  const order = new Map(fresh.map((r, i) => [r.email, new Date(Date.parse(now) + i).toISOString()]))
  for (const part of chunks(fresh))
    must(
      await mdb()
        .from('mailing_contacts')
        .upsert(
          part.map(r => ({
            company_id: companyId,
            email: r.email,
            name: r.name,
            city: r.city,
            source: r.source,
            note: r.note,
            status: isBlocked(r) ? 'refused' : history.bounced.has(r.email) ? 'bounced' : 'new',
            consent_at: consentOk(r) ? now : null,
            consent_text: consentOk(r) ? r.consentText : null,
            created_by: userId,
            created_at: order.get(r.email),
          })),
          { onConflict: 'company_id,email', ignoreDuplicates: true },
        )
        .select('id'),
    )
  // Adres już na liście: uzupełniamy tylko puste pola, a sprzeciw z pliku zawsze blokuje
  for (const r of rows.values()) {
    const c = byEmail.get(r.email)
    if (!c) continue
    const patch: Record<string, unknown> = {}
    for (const k of ['name', 'city', 'source', 'note'] as const) if (!c[k] && r[k]) patch[k] = r[k]
    if (r.consent === 'no' && c.status !== 'refused') patch.status = 'refused'
    else if (consentOk(r) && !c.consent_at) Object.assign(patch, { consent_at: now, consent_text: r.consentText })
    if (Object.keys(patch).length)
      must(
        await mdb()
          .from('mailing_contacts')
          .update({ ...patch, updated_at: now })
          .eq('id', c.id)
          .select('id'),
      )
  }
  await recordBlocks(
    userId,
    companyId,
    [...rows.values()]
      .filter(r => r.consent === 'no' && !history.refused.has(r.email))
      .map(r => ({ id: byEmail.get(r.email)?.id ?? null, email: r.email })),
  )
  const open = [...rows.values()].filter(r => !isBlocked(r))
  const added = open.filter(r => !byEmail.has(r.email)).length
  return {
    added,
    known: open.length - added,
    blocked: rows.size - open.length,
    sentBefore: open.filter(r => history.sent.has(r.email)).length,
    consentWithoutProof: [...rows.values()].filter(r => r.consent === 'yes' && !r.consentText).length,
  }
}

/** Ta sama zmiana dla wielu adresów naraz („Zaznacz wszystkie”), tylko gdy ich etap się nie zmienił. */
async function updateMany(companyId: string, groups: Map<string, { ids: string[]; status: string; patch: object }>) {
  const now = new Date().toISOString()
  const done: string[] = []
  for (const g of groups.values())
    for (const part of chunks(g.ids)) {
      const r = must(
        await mdb()
          .from('mailing_contacts')
          .update({ ...g.patch, updated_at: now })
          .eq('company_id', companyId)
          .eq('status', g.status)
          .in('id', part)
          .select('id'),
      ) as { id: string }[]
      done.push(...r.map(x => x.id))
    }
  return done
}
const addTo = (
  groups: Map<string, { ids: string[]; status: string; patch: object }>,
  c: ContactRow,
  patch: Record<string, unknown>,
) => {
  const key = `${c.status} ${JSON.stringify(patch)}`
  const g = groups.get(key) ?? { ids: [], status: c.status, patch }
  g.ids.push(c.id)
  groups.set(key, g)
}

export async function queueContacts(userId: string, companyId: string, ids: string[], risk: boolean) {
  const [contacts, history] = await Promise.all([contactsOf(companyId), historyOf(companyId)])
  const want = new Set(ids)
  const groups: Parameters<typeof updateMany>[1] = new Map()
  let blocked = 0
  for (const c of contacts.filter(x => want.has(x.id))) {
    const status = history.refused.has(c.email) ? 'refused' : c.status
    const b = queueBlock({ status, source: c.source, consentAt: c.consent_at }, history.sent.has(c.email))
    if (b && !(b.level === 'risk' && risk)) {
      blocked++
      continue
    }
    addTo(groups, c, {
      status: c.consent_at ? 'agreed' : 'queued',
      // Ponowna oferta to nowy mail, a nie odpowiedź w starym wątku
      reply_folder: null,
      reply_ref: null,
      at_own_risk_by: b ? userId : null,
      last_error: null,
    })
  }
  return { queued: (await updateMany(companyId, groups)).length, blocked }
}

export async function unqueueContacts(companyId: string, ids: string[]) {
  const { sent } = await historyOf(companyId)
  const want = new Set(ids)
  const groups: Parameters<typeof updateMany>[1] = new Map()
  for (const c of await contactsOf(companyId))
    if (want.has(c.id) && ['queued', 'agreed'].includes(c.status))
      addTo(groups, c, {
        status: c.reply_ref ? 'replied' : sent.has(c.email) ? (c.consent_at ? 'offered' : 'asked') : 'new',
        at_own_risk_by: null,
      })
  await updateMany(companyId, groups)
}

/** Blokada na stałe: adres znika z listy do wysyłki i zostaje w „Zablokowanych”. */
export async function blockContacts(userId: string, companyId: string, ids: string[]) {
  const want = new Set(ids)
  const contacts = (await contactsOf(companyId)).filter(c => want.has(c.id) && c.status !== 'refused')
  if (contacts.some(c => ['asking', 'offering'].includes(c.status)))
    throw new MailingError('Mail właśnie wychodzi. Spróbuj za chwilę', 409)
  const groups: Parameters<typeof updateMany>[1] = new Map()
  for (const c of contacts) addTo(groups, c, { status: 'refused', consent_at: null, at_own_risk_by: null })
  const done = new Set(await updateMany(companyId, groups))
  if (!done.size) throw new MailingError('Ten adres ma już inny status. Odśwież stronę', 409)
  await recordBlocks(
    userId,
    companyId,
    contacts.filter(c => done.has(c.id)),
  )
  return { blocked: done.size }
}

/** Usuwa z listy; historia zostaje, więc ponownie dodany adres dalej jest oznaczony. Zablokowanych nie usuwa. */
export async function removeContacts(companyId: string, ids: string[]) {
  const want = new Set(ids)
  const all = (await contactsOf(companyId)).filter(c => want.has(c.id) && c.status !== 'refused')
  if (all.some(c => ['asking', 'offering'].includes(c.status)))
    throw new MailingError('Mail właśnie wychodzi. Spróbuj za chwilę', 409)
  for (const part of chunks(all.map(c => c.id)))
    must(
      await mdb()
        .from('mailing_contacts')
        .delete()
        .eq('company_id', companyId)
        // Odmowa albo wysyłka z ostatniej chwili: taki adres zostaje
        .in('status', ['new', 'queued', 'asked', 'agreed', 'offered', 'replied', 'bounced', 'failed'])
        .in('id', part)
        .select('id'),
    )
}

export async function setContactSource(companyId: string, ids: string[], source: string) {
  const s = source.trim().slice(0, 300)
  if (!s) throw new MailingError('Wpisz, skąd masz adres')
  for (const part of chunks(ids))
    must(
      await mdb()
        .from('mailing_contacts')
        .update({ source: s, updated_at: new Date().toISOString() })
        .eq('company_id', companyId)
        .in('id', part)
        .select('id'),
    )
}

/** Człowiek przeczytał niejednoznaczną odpowiedź i uznał ją za zgodę: oferta idzie do kolejki. */
export async function acceptReply(companyId: string, id: string, userName: string) {
  const now = new Date().toISOString()
  const done = must(
    await mdb()
      .from('mailing_contacts')
      .update({
        status: 'agreed',
        consent_at: now,
        consent_text: `Odpowiedź e-mail, odczytana przez: ${userName}`,
        updated_at: now,
      })
      .eq('company_id', companyId)
      .eq('id', id)
      .eq('status', 'replied')
      .select('id'),
  )
  if (!done?.length) throw new MailingError('Ten adres ma już inny status. Odśwież stronę', 409)
}

export async function saveTemplate(companyId: string, b: Record<string, unknown>) {
  const t = {
    kind: b.kind === 'offer' ? ('offer' as const) : ('ask' as const),
    name: String(b.name ?? '')
      .trim()
      .slice(0, 120),
    subject: String(b.subject ?? '')
      .trim()
      .slice(0, 200),
    body: String(b.body ?? '')
      .trim()
      .slice(0, 10_000),
  }
  if (!t.name) throw new MailingError('Wpisz nazwę szablonu')
  const problem = templateProblem(t)
  if (problem) throw new MailingError(problem)
  const q = mdb().from('mailing_templates')
  const row = must(
    typeof b.id === 'string'
      ? await q
          .update({ name: t.name, subject: t.subject, body: t.body, updated_at: new Date().toISOString() })
          .eq('id', b.id)
          .eq('company_id', companyId)
          .eq('kind', t.kind)
          .select('id')
          .maybeSingle()
      : await q
          .insert({ ...t, company_id: companyId })
          .select('id')
          .single(),
  )
  if (!row) throw new MailingError('Nie znaleziono szablonu', 404)
  return row.id as string
}

export async function deleteTemplate(companyId: string, id: string) {
  const all = await templatesOf(companyId)
  const t = all.find(x => x.id === id)
  if (!t) return
  if (all.filter(x => x.kind === t.kind).length < 2) throw new MailingError('To ostatni szablon tego rodzaju')
  must(await mdb().from('mailing_templates').delete().eq('company_id', companyId).eq('id', id).select('id'))
}

export async function saveSettings(userId: string, companyId: string, b: Record<string, unknown>) {
  const [accounts, templates] = await Promise.all([
    listMailAccounts(userId, 'company', companyId),
    templatesOf(companyId),
  ])
  const account = accounts.find(a => a.id === b.accountId && !a.read_only)
  const ask = templates.find(t => t.id === b.askTemplateId && t.kind === 'ask')
  const offer = templates.find(t => t.id === b.offerTemplateId && t.kind === 'offer')
  const active = b.active === true
  if (active) {
    if (!account) throw new MailingError('Wybierz skrzynkę, z której wychodzą maile')
    if (!ask || !offer) throw new MailingError('Wybierz szablon pytania o zgodę i szablon oferty')
    for (const t of [ask, offer]) {
      const p = templateProblem(t)
      if (p) throw new MailingError(`Szablon „${t.name}”: ${p}`)
    }
  }
  const limit = Math.round(Number(b.dailyLimit))
  must(
    await mdb()
      .from('mailing_settings')
      .upsert(
        {
          company_id: companyId,
          active,
          account_id: account?.id ?? null,
          user_id: userId,
          daily_limit: Number.isFinite(limit) ? Math.min(Math.max(limit, 1), MAX_DAILY_LIMIT) : DEFAULT_DAILY_LIMIT,
          ask_template_id: ask?.id ?? null,
          offer_template_id: offer?.id ?? null,
          ...(active ? { last_error: null } : {}),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'company_id' },
      )
      .select('company_id'),
  )
}
