import { companyRolesForUser } from '@/lib/auth/company-access'
import { isDemoCompany } from '@/lib/demo/guard'
import { getMailAccess } from '@/lib/mail/accounts'
import { buildMailBodies, htmlToPlain } from '@/lib/mail/compose'
import type { MailSession } from '@/lib/mail/provider'
import { withMailSession } from '@/lib/mail/session'
import { MailError, type MailListItem } from '@/lib/mail/types'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'
import { isTeamAdminRole } from '@/lib/team'
import {
  BOUNCE_STOP,
  bouncedEmails,
  classifyReply,
  domainOf,
  isFreeDomain,
  renderTemplate,
  replyTop,
  sendQuota,
  templateProblem,
  type MailingTemplate,
  type ReplyKind,
} from './core'
import { MailingError, mdb, must, sentToday, templatesOf, type ContactRow, type SettingsRow } from './server'

/**
 * Przebieg listy mailingowej (cron co 15 minut): odczyt odpowiedzi ze skrzynki, oferty do firm ze zgodą,
 * a w godzinach pracy kolejne pytania o zgodę w dziennym limicie. Mail najpierw jest zapisany w historii i dopiero
 * wychodzi, więc przerwany przebieg nie wyśle go drugi raz.
 */

const MAX_INBOX_PAGES = 10
/** Odpowiedzi czytamy do 60 dni od ostatniego maila do firmy. */
const WATCH_DAYS = 60
const OFFERS_PER_RUN = 10
const iso = (ms = Date.now()) => new Date(ms).toISOString()

async function setContact(id: string, from: string[], patch: Record<string, unknown>): Promise<boolean> {
  const r = must(
    await mdb()
      .from('mailing_contacts')
      .update({ ...patch, updated_at: iso() })
      .eq('id', id)
      .in('status', from)
      .select('id'),
  )
  return !!r?.length
}

const setSettings = async (companyId: string, patch: Record<string, unknown>) =>
  must(await mdb().from('mailing_settings').update(patch).eq('company_id', companyId).select('company_id'))

/** Do kogo należy mail: dokładny adres albo inna osoba z tej samej firmowej domeny (wtedy czyta człowiek). */
export function matchContact<T extends { email: string }>(
  from: string,
  contacts: T[],
): { contact: T; exact: boolean } | null {
  const f = from.toLowerCase()
  const exact = contacts.find(c => c.email === f)
  if (exact) return { contact: exact, exact: true }
  if (isFreeDomain(f)) return null
  const same = contacts.filter(c => domainOf(c.email) === domainOf(f))
  return same.length === 1 ? { contact: same[0], exact: false } : null
}

/** Adres, na który pisaliśmy; id = null, gdy ktoś usunął go potem z listy (odmowa i tak musi go zablokować). */
type Watched = { id: string | null; email: string; last_sent_at: string }

async function watchedOf(companyId: string): Promise<Watched[]> {
  const since = iso(Date.now() - WATCH_DAYS * 86400_000)
  const listed = await allRows<Watched>(
    mdb()
      .from('mailing_contacts')
      .select('id, email, last_sent_at')
      .eq('company_id', companyId)
      .in('status', ['asked', 'offered', 'replied', 'agreed', 'queued', 'failed'])
      .gte('last_sent_at', since),
  )
  if (listed.error) throw listed.error
  const removed = await allRows<{ email: string; created_at: string }>(
    mdb()
      .from('mailing_messages')
      .select('id, email, created_at')
      .eq('company_id', companyId)
      .eq('direction', 'out')
      .in('status', ['sent', 'sending'])
      .is('contact_id', null)
      .gte('created_at', since),
  )
  if (removed.error) throw removed.error
  const out = new Map(listed.data.map(c => [c.email, c]))
  for (const m of removed.data) {
    const c = out.get(m.email)
    if (!c || (!c.id && c.last_sent_at < m.created_at))
      out.set(m.email, { id: null, email: m.email, last_sent_at: m.created_at })
  }
  return [...out.values()]
}

/** Dokładny adres, potem inna osoba z firmy, która jest na liście, a na końcu z firmy usuniętej z listy. */
function matchWatched(from: string, contacts: Watched[]) {
  const listed = matchContact(
    from,
    contacts.filter(c => c.id),
  )
  if (listed?.exact) return listed
  const removed = matchContact(
    from,
    contacts.filter(c => !c.id),
  )
  return removed?.exact ? removed : (listed ?? removed)
}

/** Po adresie, bo usunięty z listy adres mógł zostać dodany jeszcze raz. */
const blockEmail = async (companyId: string, email: string) =>
  must(
    await mdb()
      .from('mailing_contacts')
      .update({ status: 'refused', consent_at: null, updated_at: iso() })
      .eq('company_id', companyId)
      .eq('email', email)
      .in('status', ['new', 'asked', 'offered', 'replied', 'agreed', 'queued', 'failed'])
      .select('id'),
  )

async function readInbox(s: MailSession, st: SettingsRow, contacts: Watched[]): Promise<void> {
  const started = iso()
  const since = st.inbox_checked_at
    ? Date.parse(st.inbox_checked_at) - 3600_000
    : Math.min(...contacts.map(c => Date.parse(c.last_sent_at)))
  const inbox = (await s.folders()).find(f => f.role === 'inbox')
  if (!inbox) throw new Error('Nie znalazłem folderu odebranych')
  const items: MailListItem[] = []
  for (let page = 0; page < MAX_INBOX_PAGES; page++) {
    const p = await s.list(inbox.id, page)
    const recent = p.items.filter(i => !i.date || Date.parse(i.date) >= since)
    items.push(...recent)
    if (!p.hasMore || recent.length < p.items.length) break
  }
  const known = new Set(contacts.map(c => c.email))
  // Od najstarszego: „TAK”, a potem „jednak nie” kończy się odmową
  for (const item of items.reverse()) {
    const from = item.from?.address?.toLowerCase()
    if (!from) continue
    const system = /^(mailer-daemon|postmaster|mail-daemon)@/.test(from)
    const match = system ? null : matchWatched(from, contacts)
    if (!system && !match) continue
    if (match && item.date && Date.parse(item.date) < Date.parse(match.contact.last_sent_at) - 60_000) continue
    const extRef = `${st.account_id}:${item.id}`
    const seen = must(
      await mdb()
        .from('mailing_messages')
        .select('id')
        .eq('company_id', st.company_id)
        // zwrot dotyczący kilku adresów ma dopisek #adres
        .in('ext_ref', [extRef, ...contacts.slice(0, system ? 100 : 0).map(c => `${extRef}#${c.id ?? c.email}`)])
        .limit(1),
    )
    if (seen?.length) continue
    const m = await s.get(inbox.id, item.id, true)
    const text = m.text?.trim() ? m.text : htmlToPlain(m.html ?? '')
    let kind: ReplyKind = classifyReply({ from, subject: item.subject, text })
    const targets = system
      ? contacts.filter(c => bouncedEmails(`${item.subject}\n${text}`, known).includes(c.email))
      : [match!.contact]
    // Zgoda musi przyjść z adresu, na który pytaliśmy; inna osoba z firmy = do przeczytania
    if (match && !match.exact && kind === 'yes') kind = 'other'
    for (const c of targets) {
      // Najpierw etap, potem historia: przerwany przebieg przeczyta mail jeszcze raz, zamiast go zgubić
      if (kind === 'no') await blockEmail(st.company_id, c.email)
      else if (!c.id) {
        // Adresu nie ma już na liście: odpowiedź zostaje tylko w historii
      } else if (kind === 'bounce') await setContact(c.id, ['asked', 'offered'], { status: 'bounced' })
      else if (kind === 'yes') {
        const asked = await setContact(c.id, ['asked'], {
          status: 'agreed',
          consent_at: item.date ?? iso(),
          consent_text: replyTop(text).slice(0, 500),
          reply_folder: inbox.id,
          reply_ref: item.id,
        })
        // „Tak, proszę zadzwonić” po ofercie: to już rozmowa, nie druga oferta
        if (!asked) await setContact(c.id, ['offered'], { status: 'replied' })
      } else if (kind === 'other')
        await setContact(c.id, ['asked', 'offered'], {
          status: 'replied',
          reply_folder: inbox.id,
          reply_ref: item.id,
        })
      const { error } = await mdb()
        .from('mailing_messages')
        .insert({
          company_id: st.company_id,
          contact_id: c.id,
          email: c.email,
          direction: 'in',
          kind,
          subject: item.subject.slice(0, 300),
          body: (kind === 'bounce' ? text : replyTop(text)).slice(0, 4000),
          status: 'received',
          ext_ref: targets.length > 1 ? `${extRef}#${c.id ?? c.email}` : extRef,
          created_at: item.date ?? iso(),
        })
      if (error && error.code !== '23505') throw new Error(error.message)
    }
  }
  await setSettings(st.company_id, { inbox_checked_at: started })
}

type Sender = { name: string; company: string; email: string }

/** Jeden mail: zajęcie adresu → wpis w historii → wysyłka → wynik. false = błąd, przerwij przebieg. */
async function sendOne(
  s: MailSession,
  st: SettingsRow,
  c: ContactRow,
  t: MailingTemplate,
  sender: Sender,
): Promise<boolean> {
  const ask = t.kind === 'ask'
  const ready = ask ? 'queued' : 'agreed'
  const busy = ask ? 'asking' : 'offering'
  // Kopia firmy demo ani jej lista nigdy nie wysyła (sprawdzane też na początku przebiegu)
  if (await isDemoCompany(st.company_id)) return false
  if (!(await setContact(c.id, [ready], { status: busy, claimed_at: iso() }))) return true
  const { subject, text } = renderTemplate(t, c, sender)
  let messageId: string | null = null
  try {
    const row = must(
      await mdb()
        .from('mailing_messages')
        .insert({
          company_id: st.company_id,
          contact_id: c.id,
          email: c.email,
          direction: 'out',
          kind: t.kind,
          subject,
          body: text,
          status: 'sending',
          at_own_risk: !!c.at_own_risk_by,
          user_id: c.at_own_risk_by ?? st.user_id,
        })
        .select('id')
        .single(),
    )
    messageId = row!.id as string
    const bodies = buildMailBodies(text, '')
    await s.send(
      {
        to: [{ name: c.name, address: c.email }],
        cc: [],
        bcc: [],
        subject,
        html: bodies.html,
        text: bodies.text,
        attachments: [],
        source:
          !ask && c.reply_folder && c.reply_ref ? { folder: c.reply_folder, id: c.reply_ref, mode: 'reply' } : null,
      },
      { name: sender.name, address: sender.email },
    )
  } catch (e) {
    const error = safeErrorText(e) || 'Nie udało się wysłać'
    await setContact(c.id, [busy], { status: 'failed', last_error: error })
    if (messageId)
      must(await mdb().from('mailing_messages').update({ status: 'failed', error }).eq('id', messageId).select('id'))
    await setSettings(st.company_id, { last_error: error })
    return false
  }
  must(await mdb().from('mailing_messages').update({ status: 'sent' }).eq('id', messageId!).select('id'))
  await setContact(c.id, [busy], {
    status: ask ? 'asked' : 'offered',
    last_sent_at: iso(),
    at_own_risk_by: null,
    last_error: null,
  })
  return true
}

/** Osoba, z której skrzynki wychodzą maile, nadal zarządza firmą. */
async function stillAdmin(userId: string, companyId: string): Promise<boolean> {
  if (isTeamAdminRole((await companyRolesForUser(userId, [companyId])).get(companyId))) return true
  return must(await mdb().from('users').select('role').eq('id', userId).maybeSingle())?.role === 'super_admin'
}

const pause = (companyId: string, reason: string) => setSettings(companyId, { active: false, last_error: reason })

export async function runMailing(st: SettingsRow, companyName: string, now = new Date()): Promise<{ sent: number }> {
  const none = { sent: 0 }
  if (!st.account_id || !st.user_id || (await isDemoCompany(st.company_id))) return none
  // Jeden przebieg naraz dla firmy
  const lock = must(
    await mdb()
      .from('mailing_settings')
      .update({ last_run_at: iso() })
      .eq('company_id', st.company_id)
      .or(`last_run_at.is.null,last_run_at.lt.${iso(Date.now() - 10 * 60_000)}`)
      .select('company_id'),
  )
  if (!lock?.length) return none
  // Przerwana wysyłka: nie wiemy, czy mail wyszedł, więc nie wysyłamy go drugi raz
  for (const [busy, done] of [
    ['asking', 'asked'],
    ['offering', 'offered'],
  ])
    must(
      await mdb()
        .from('mailing_contacts')
        .update({ status: done, last_sent_at: iso() })
        .eq('company_id', st.company_id)
        .eq('status', busy)
        .lt('claimed_at', iso(Date.now() - 30 * 60_000))
        .select('id'),
    )

  const load = async (statuses: string[], limit: number) =>
    (must(
      await mdb()
        .from('mailing_contacts')
        .select('*')
        .eq('company_id', st.company_id)
        .in('status', statuses)
        .order('updated_at')
        .order('id')
        .limit(limit),
    ) ?? []) as ContactRow[]
  const watched = await watchedOf(st.company_id)
  const waiting = st.active ? await load(['queued', 'agreed'], 1) : []
  if (!watched.length && !waiting.length) return none

  if (!(await stillAdmin(st.user_id, st.company_id))) {
    // Bez wyłączania: chwilowy błąd bazy też wygląda jak brak roli, a następny przebieg sprawdzi to jeszcze raz
    await setSettings(st.company_id, { last_error: 'Osoba, która uruchomiła wysyłkę, nie zarządza tą firmą' })
    return none
  }
  const access = await getMailAccess(st.user_id, st.account_id)
  if (access.readOnly) {
    await pause(st.company_id, 'Do tej skrzynki masz tylko podgląd')
    return none
  }
  const sender: Sender = {
    name: access.senderName || companyName,
    company: companyName,
    email: access.account.email,
  }
  let sent = 0
  await withMailSession(
    access.account,
    async s => {
      if (watched.length) await readInbox(s, st, watched)
      if (!st.active) return
      const day = iso(now.getTime() - 86400_000)
      const recent = (must(
        await mdb()
          .from('mailing_messages')
          .select('kind, status')
          .eq('company_id', st.company_id)
          .gte('created_at', day)
          .or('kind.eq.bounce,status.eq.failed')
          .limit(100),
      ) ?? []) as { kind: string; status: string }[]
      if (recent.length >= BOUNCE_STOP) {
        await pause(
          st.company_id,
          `Wysyłka wstrzymana: ${recent.length} zwroty lub błędy w ciągu doby. Sprawdź adresy na liście`,
        )
        return
      }
      const templates = await templatesOf(st.company_id)
      const pick = (id: string | null, kind: MailingTemplate['kind']) =>
        templates.find(t => t.id === id && t.kind === kind && !templateProblem(t))
      const ask = pick(st.ask_template_id, 'ask')
      const offer = pick(st.offer_template_id, 'offer')
      if (!ask || !offer) {
        await pause(st.company_id, 'Wybierz i uzupełnij szablony')
        return
      }
      let quota = sendQuota(now, st.daily_limit, await sentToday(st.company_id, now))
      const agreed = await load(['agreed'], 200)
      // Odpowiedź „TAK” dostaje ofertę od razu; zgody z pliku idą w dziennym limicie jak pytania
      for (const c of agreed.filter(x => x.reply_ref).slice(0, OFFERS_PER_RUN)) {
        if (!(await sendOne(s, st, c, offer, sender))) return
        sent++
        quota--
      }
      if (quota <= 0) return
      const next: [ContactRow, MailingTemplate][] = [
        ...agreed.filter(x => !x.reply_ref).map((c): [ContactRow, MailingTemplate] => [c, offer]),
        ...(await load(['queued'], quota)).map((c): [ContactRow, MailingTemplate] => [c, ask]),
      ]
      for (const [c, t] of next.slice(0, quota)) {
        if (!(await sendOne(s, st, c, t, sender))) return
        sent++
      }
    },
    'mailing',
  )
  return { sent }
}

/**
 * Odpowiedź człowieka w rozmowie z firmą. Najpierw czyta skrzynkę: jeśli firma w międzyczasie poprosiła o usunięcie
 * albo napisała coś nowego, mail nie wychodzi. `seenId` = ostatnia odpowiedź firmy, którą człowiek ma na ekranie.
 */
export async function replyToContact(
  userId: string,
  companyId: string,
  contactId: string,
  rawText: unknown,
  seenId: unknown,
): Promise<void> {
  const text = typeof rawText === 'string' ? rawText.trim().slice(0, 10_000) : ''
  if (!text) throw new MailingError('Wpisz treść odpowiedzi')
  if (await isDemoCompany(companyId)) throw new MailingError('W demo lista mailingowa nic nie wysyła', 403)
  const st = must(
    await mdb().from('mailing_settings').select('*').eq('company_id', companyId).maybeSingle(),
  ) as SettingsRow | null
  if (!st?.account_id) throw new MailingError('Wybierz skrzynkę, z której wychodzą maile')
  const company = must(await mdb().from('companies').select('name').eq('id', companyId).maybeSingle())
  const access = await getMailAccess(userId, st.account_id)
  if (access.readOnly) throw new MailingError('Do tej skrzynki masz tylko podgląd', 403)
  await withMailSession(
    access.account,
    async s => {
      const watched = await watchedOf(companyId)
      if (watched.length) await readInbox(s, st, watched)
      const c = must(
        await mdb().from('mailing_contacts').select('*').eq('company_id', companyId).eq('id', contactId).maybeSingle(),
      ) as ContactRow | null
      if (!c) throw new MailingError('Nie znaleziono adresu', 404)
      if (c.status === 'refused') throw new MailingError('Adres zablokowany. Nie wolno do niego pisać.', 409)
      if (['asking', 'offering'].includes(c.status))
        throw new MailingError('Mail właśnie wychodzi. Spróbuj za chwilę', 409)
      const last = (must(
        await mdb()
          .from('mailing_messages')
          .select('id, subject, ext_ref')
          .eq('company_id', companyId)
          .eq('email', c.email)
          .eq('direction', 'in')
          .in('kind', ['yes', 'other'])
          .order('created_at', { ascending: false })
          .limit(1),
      ) ?? [])[0] as { id: string; subject: string | null; ext_ref: string | null } | undefined
      if (!last) throw new MailingError('Ta firma jeszcze nie odpowiedziała')
      if (last.id !== seenId)
        throw new MailingError('Firma napisała coś nowego. Przeczytaj i wyślij odpowiedź jeszcze raz', 409)

      // Odpowiadamy w tym samym wątku; przeniesiony albo skasowany mail = zwykła wiadomość z tym samym tematem
      const prefix = `${st.account_id}:`
      const inbox = (await s.folders()).find(f => f.role === 'inbox')
      const ref = last.ext_ref?.startsWith(prefix) ? last.ext_ref.slice(prefix.length).split('#')[0] : null
      let to = c.email
      let source: { folder: string; id: string; mode: 'reply' } | null = null
      if (inbox && ref)
        try {
          // Mogła odpisać inna osoba z firmy: wtedy odpowiadamy jej
          to = (await s.get(inbox.id, ref, true)).from?.address?.toLowerCase() || c.email
          source = { folder: inbox.id, id: ref, mode: 'reply' }
        } catch (e) {
          if (!(e instanceof MailError) || e.status !== 404) throw e
        }
      const base = (last.subject ?? '').trim() || 'Państwa odpowiedź'
      const subject = /^re:/i.test(base) ? base : `Re: ${base}`
      const row = must(
        await mdb()
          .from('mailing_messages')
          .insert({
            company_id: companyId,
            contact_id: c.id,
            email: c.email,
            direction: 'out',
            kind: 'other',
            subject,
            body: text,
            status: 'sending',
            user_id: userId,
          })
          .select('id')
          .single(),
      )
      const bodies = buildMailBodies(text, '')
      try {
        await s.send(
          {
            to: [{ name: c.name, address: to }],
            cc: [],
            bcc: [],
            subject,
            html: bodies.html,
            text: bodies.text,
            attachments: [],
            source,
          },
          { name: access.senderName || company?.name || '', address: access.account.email },
        )
      } catch (e) {
        const error = safeErrorText(e) || 'Nie udało się wysłać'
        must(await mdb().from('mailing_messages').update({ status: 'failed', error }).eq('id', row!.id).select('id'))
        throw e instanceof MailError ? e : new MailingError(error, 502)
      }
      must(await mdb().from('mailing_messages').update({ status: 'sent' }).eq('id', row!.id).select('id'))
      await setContact(c.id, [c.status], {
        ...(c.status === 'replied' ? { status: c.consent_at ? 'offered' : 'asked' } : {}),
        last_sent_at: iso(),
      })
    },
    'mailing',
  )
}

export async function runAllMailing(deadline: number) {
  const rows = (must(
    await mdb()
      .from('mailing_settings')
      .select('*, companies!inner(name, deleted_at)')
      .is('companies.deleted_at', null)
      .not('account_id', 'is', null)
      .order('last_run_at', { ascending: true, nullsFirst: true })
      .order('company_id')
      .limit(1000),
  ) ?? []) as (SettingsRow & { companies: { name: string } })[]
  let sent = 0
  let left = 0
  const failed: { companyId: string; message: string }[] = []
  for (const r of rows) {
    if (Date.now() > deadline) {
      left++
      continue
    }
    try {
      sent += (await runMailing(r, r.companies.name)).sent
    } catch (e) {
      const message = safeErrorText(e)
      failed.push({ companyId: r.company_id, message })
      await setSettings(r.company_id, { last_error: message }).catch(() => null)
    }
  }
  return { companies: rows.length, sent, left, failed }
}
