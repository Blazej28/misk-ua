import { hasCompanyCodeLength } from '@/lib/country/ua/ids'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { appUrl, exactILike, teamManagerEmails, trySendEmail } from '@/lib/team-server'
import { normalizePhone } from '@/lib/phone'
import { sendPushToUser } from '@/lib/push/send'
import { withCompany } from '@/lib/company-link'
import { sendWhatsAppText, sessionOpen, whatsappConfigured } from '@/lib/whatsapp/send'
import { cleanPosition } from '@/lib/join-positions'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * Prośba o dołączenie do istniejącej firmy (ten sam NIP).
 *
 * Zasada bezpieczeństwa: podanie NIP-u firmy, która już jest w systemie, NIGDY nie daje dostępu do jej danych.
 * Powstaje tylko prośba do właściciela; dostęp (rola i zakres) nadaje właściciel albo administrator
 * w „Dostępy firmy”. Do tego czasu nowa osoba ma wyłącznie własne, puste konto.
 */

export interface JoinRequester {
  id: string
  name: string
  email: string
}

export type JoinRequestResult =
  | { status: 'created'; companyId: string; companyName: string }
  | { status: 'already_pending'; companyId: string; companyName: string }
  | { status: 'already_member'; companyId: string; companyName: string }
  | { status: 'not_found' }
  | { status: 'error'; error: string }

/** Firma (nieusunięta) o tym NIP; NIP bez kresek i spacji. */
export async function findCompanyByNip(
  nip: string,
): Promise<{ id: string; name: string; unverified?: boolean } | null> {
  const clean = nip.replace(/\D/g, '')
  if (!hasCompanyCodeLength(clean)) return null
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('id, name, created_at, owner_verified_at, is_demo')
    .eq('nip', clean)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(1)
  const c = data?.[0]
  if (!c) return null
  // Firma bez potwierdzonego właściciela (KSeF, bank, superadmin): możliwe zajęcie cudzego NIP-u (D2-02)
  const unverified = !c.is_demo && !c.owner_verified_at && 'owner_verified_at' in c
  return { id: c.id as string, name: c.name as string, ...(unverified ? { unverified: true } : {}) }
}

/** Tworzy prośbę o dostęp do firmy i powiadamia właściciela. Nie dodaje nikogo do firmy. */
export async function requestJoinCompany(
  company: { id: string; name: string },
  user: JoinRequester,
  message?: string | null,
  position?: string | null,
): Promise<JoinRequestResult> {
  const supabase = createServiceRoleClient()

  const { data: link } = await supabase
    .from('company_users')
    .select('id')
    .eq('company_id', company.id)
    .eq('user_id', user.id)
    .limit(1)
  if (link && link.length > 0) return { status: 'already_member', companyId: company.id, companyName: company.name }

  const msg = (message ?? '').trim().slice(0, 500) || null
  const pos = cleanPosition(position)
  const { error } = await supabase.from('company_invitations').insert({
    company_id: company.id,
    kind: 'request',
    email: user.email.toLowerCase(),
    user_id: user.id,
    message: msg,
    ...(pos ? { requester_position: pos } : {}),
    created_by: user.id,
  })
  if (error) {
    // unikalny indeks: prośba tej osoby do tej firmy już czeka
    if (error.code === '23505') return { status: 'already_pending', companyId: company.id, companyName: company.name }
    return { status: 'error', error: safeErrorText(error.message) }
  }

  await notifyOwnersAboutJoinRequest(company, user, msg, pos).catch(e =>
    console.error('[join-request] powiadomienie:', (e as Error).message),
  )
  return { status: 'created', companyId: company.id, companyName: company.name }
}

/** Właściciele firmy (pierwszy założyciel i kolejni właściciele); gdy ich nie ma – osoby zarządzające zespołem. */
export async function ownersOf(companyId: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('user_id, role, users:user_id (id, email, phone)')
    .eq('company_id', companyId)
    .in('role', ['company_owner', 'owner'])
  return (
    (data ?? []) as unknown as {
      user_id: string
      users: { id: string; email: string | null; phone: string | null } | null
    }[]
  )
    .map(r => r.users)
    .filter((u): u is { id: string; email: string | null; phone: string | null } => !!u)
}

export async function notifyOwnersAboutJoinRequest(
  company: { id: string; name: string },
  user: JoinRequester,
  message: string | null,
  position: string | null = null,
) {
  const supabase = createServiceRoleClient()
  const owners = await ownersOf(company.id)
  const link = '/client/my-accountants'
  const title = `Prośba o dostęp: ${user.name}`
  const text =
    `${user.name} (${user.email}) podał(a) NIP Twojej firmy ${company.name} i prosi o dołączenie do niej.` +
    (position ? `\nFunkcja w firmie (wg tej osoby): ${position}` : '') +
    (message ? `\n\nWiadomość: ${message}` : '') +
    `\n\nDopóki nie zaakceptujesz prośby, ta osoba nie widzi żadnych danych firmy. ` +
    `Jeśli jej nie znasz, odrzuć prośbę. Akceptując, wybierasz rolę i zakres dostępu.`

  // 1) Dzwonek w aplikacji firmy
  const { error: nErr } = await supabase.from('client_notifications').insert({
    company_id: company.id,
    title,
    body: text,
    type: 'system',
    status: 'unread',
    metadata: { kind: 'join_request', requester_id: user.id, link },
  })
  if (nErr) console.error('[join-request] dzwonek:', nErr.message)

  // 2) E-mail do właściciela (gdy brak właściciela – do osób zarządzających zespołem)
  const ownerEmails = [...new Set(owners.map(o => o.email).filter((e): e is string => !!e))]
  const to = ownerEmails.length > 0 ? ownerEmails : await teamManagerEmails(company.id)
  await trySendEmail(to, `${user.name} prosi o dostęp do firmy ${company.name}`, text, {
    label: 'Rozpatrz prośbę',
    url: withCompany(`${appUrl()}${link}`, company.id),
  })

  // 3) Powiadomienie push na urządzenia właściciela
  await Promise.all(
    owners.map(o =>
      sendPushToUser(o.id, {
        title,
        body: `${user.name} prosi o dostęp do ${company.name}`,
        url: link,
        companyId: company.id,
        tag: 'join-request',
      }).catch(() => 0),
    ),
  )

  // 4) WhatsApp, jeśli właściciel ma numer (Meta pozwala na zwykły tekst tylko w 24 h od jego ostatniej wiadomości)
  if (whatsappConfigured()) {
    for (const o of owners) {
      if (!o.phone) continue
      if (!(await sessionOpen(o.phone))) continue
      await sendWhatsAppText({
        to: o.phone,
        body:
          `${user.name} (${user.email}) prosi o dostęp do firmy ${company.name}. ` +
          `Bez Twojej zgody nie zobaczy danych firmy. Rozpatrz: ${withCompany(`${appUrl()}${link}`, company.id)}`,
        companyId: company.id,
        companyName: company.name,
      })
    }
  }
}

/** Skąd przyszła próba: IP i przeglądarka/urządzenie (do dziennika bezpieczeństwa). */
export interface AttemptMeta {
  ip: string | null
  userAgent: string | null
}

export function requestMeta(req: Request): AttemptMeta {
  const h = req.headers
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || null
  const ua = h.get('user-agent')
  return { ip: ip ? ip.slice(0, 64) : null, userAgent: ua ? ua.slice(0, 300) : null }
}

/** Krótki opis urządzenia z user-agenta, np. „Chrome, Windows”. */
export function describeDevice(ua: string | null | undefined): string {
  if (!ua) return 'nieznane urządzenie'
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'przeglądarka'
  const os = /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'system nieznany'
  return `${browser}, ${os}`
}

export interface NipAttempt {
  company: { id: string; name: string; unverified?: boolean }
  nip: string
  name: string | null
  email: string | null
  phone?: string | null
  message?: string | null
  /** funkcja w firmie podana przez tę osobę, np. „Członek zarządu” */
  position?: string | null
  userId?: string | null
  source: 'register' | 'add_company'
  joinRequested: boolean
  meta?: AttemptMeta | null
}

/** Treść „kto, kiedy, skąd” – ta sama dla właściciela i superadmina. */
export function attemptDetailsText(a: NipAttempt, at = new Date()): string {
  const when = at.toLocaleString(APP_LOCALE, { timeZone: APP_TIME_ZONE })
  return [
    `Kto: ${a.name ?? 'nie podano'}`,
    `E-mail: ${a.email ?? 'nie podano'}`,
    `Telefon: ${a.phone || 'nie podano'}`,
    a.position ? `Funkcja w firmie (wg tej osoby): ${a.position}` : '',
    `Kiedy: ${when}`,
    `Firma: ${a.company.name}, NIP ${a.nip}`,
    `Gdzie: ${a.source === 'register' ? 'formularz rejestracji' : 'dodawanie firmy w panelu (zalogowany)'}`,
    `IP: ${a.meta?.ip ?? 'nieznane'}`,
    `Urządzenie: ${describeDevice(a.meta?.userAgent)}`,
    a.message ? `Wiadomość: ${a.message}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * Próba użycia NIP-u firmy, która już jest w systemie (rejestracja albo dodanie firmy).
 * Zabezpieczenie przed przejęciem firmy: każda próba trafia do dziennika (company_admin_events,
 * z e-mailem, telefonem, IP i urządzeniem) i do superadmina (e-mail + push).
 * Ten sam adres + NIP: najwyżej jeden e-mail na godzinę; ponad 10 prób na firmę w godzinę – tylko dziennik.
 */
export async function reportNipAttempt(a: NipAttempt): Promise<{ repeated: boolean; flood: boolean }> {
  const supabase = createServiceRoleClient()
  const email = (a.email ?? '').trim().toLowerCase() || null
  const since = new Date(Date.now() - 3600_000).toISOString()
  const { data: recent } = await supabase
    .from('company_admin_events')
    .select('id, details')
    .eq('company_id', a.company.id)
    .eq('action', 'nip_attempt')
    .gte('created_at', since)
    .limit(50)
  const flood = (recent ?? []).length >= 10
  const repeated = (recent ?? []).some(r => {
    const d = r.details as { email?: string; join_requested?: boolean } | null
    return d?.email === email && d?.join_requested === a.joinRequested
  })

  const { error } = await supabase.from('company_admin_events').insert({
    company_id: a.company.id,
    company_name: a.company.name,
    company_nip: a.nip,
    action: 'nip_attempt',
    actor_id: a.userId ?? null,
    actor_name: a.name,
    details: {
      email,
      phone: a.phone || null,
      message: a.message || null,
      position: a.position || null,
      source: a.source,
      join_requested: a.joinRequested,
      ip: a.meta?.ip ?? null,
      user_agent: a.meta?.userAgent ?? null,
      device: describeDevice(a.meta?.userAgent),
    },
  })
  if (error) console.error('[nip-attempt] dziennik:', error.message)
  if (repeated || flood) return { repeated, flood }

  const { data: admins } = await supabase.from('users').select('id, email').eq('role', 'super_admin').limit(10)
  const who = `${a.name ?? 'Ktoś'}${email ? ` (${email})` : ''}`
  const title = `Próba dołączenia do firmy: NIP ${a.nip}`
  const text =
    `Ktoś podał NIP firmy, która już jest w systemie. Nie dostał dostępu do jej danych.\n\n` +
    attemptDetailsText({ ...a, email }) +
    (a.company.unverified
      ? `\n\nUWAGA: właściciel tej firmy nie potwierdził jeszcze, że NIP należy do niego (KSeF, bank). ` +
        `Jeśli ta osoba jest prawdziwym właścicielem, sprawdź firmę w panelu superadmina → „Potwierdzenie firm”.`
      : '') +
    `\n\n${a.joinRequested ? 'Właściciel firmy dostał pytanie, czy chce dodać tę osobę.' : 'Osoba nie wysłała prośby o dołączenie.'}` +
    `\nWszystkie próby: panel superadmina → „Próby NIP”.`
  const to = (admins ?? []).map(x => x.email as string).filter(Boolean)
  await trySendEmail(to, title, text, { label: 'Otwórz panel superadmina', url: `${appUrl()}/nimda` })
  await Promise.all(
    (admins ?? []).map(x =>
      sendPushToUser(x.id as string, {
        title,
        body: `${who}: ${a.company.name}`,
        url: '/nimda',
        tag: 'nip-attempt',
      }).catch(() => 0),
    ),
  )
  return { repeated, flood }
}

/**
 * Rejestracja: osoba (jeszcze bez konta) podała NIP firmy z systemu. Właściciel dostaje pytanie,
 * czy chce ją dodać – jeśli tak, wysyła zaproszenie na jej adres w „Dostępy firmy”.
 * Osoba nie dostaje żadnego dostępu ani nazwy firmy.
 */
export async function notifyOwnersAboutSignupAttempt(a: NipAttempt) {
  const supabase = createServiceRoleClient()
  const company = a.company
  const name = a.name ?? 'Ktoś'
  const email = a.email ?? ''
  const owners = await ownersOf(company.id)
  const link = '/client/my-accountants'
  const title = `Ktoś chce dołączyć do firmy: ${name}`
  const text =
    `Ktoś zakłada konto i podał NIP Twojej firmy ${company.name}. Ta osoba NIE ma dostępu do danych firmy.\n\n` +
    attemptDetailsText(a) +
    `\n\nTa osoba jest już na liście „Osoby z dostępem” w „Dostępy firmy” jako oczekująca. ` +
    `Jeśli chcesz ją dodać, zaznacz, do czego ma mieć dostęp, i kliknij „Zatwierdź” – dostanie e-mail i WhatsApp, że może się zalogować. ` +
    `Jeśli jej nie znasz albo to podejrzana próba, kliknij „Odrzuć” – superadmin też dostał tę informację.`

  const { error: nErr } = await supabase.from('client_notifications').insert({
    company_id: company.id,
    title,
    body: text,
    type: 'system',
    status: 'unread',
    metadata: { kind: 'signup_nip_attempt', email, link },
  })
  if (nErr) console.error('[signup-attempt] dzwonek:', nErr.message)

  const ownerEmails = [...new Set(owners.map(o => o.email).filter((e): e is string => !!e))]
  const to = ownerEmails.length > 0 ? ownerEmails : await teamManagerEmails(company.id)
  await trySendEmail(to, `${name} chce dołączyć do firmy ${company.name}`, text, {
    label: 'Zatwierdź lub odrzuć',
    url: withCompany(`${appUrl()}${link}`, company.id),
  })
  await Promise.all(
    owners.map(o =>
      sendPushToUser(o.id, {
        title,
        body: `${name} (${email}) podał(a) NIP ${company.name}`,
        url: link,
        companyId: company.id,
        tag: 'signup-attempt',
      }).catch(() => 0),
    ),
  )
  if (whatsappConfigured()) {
    for (const o of owners) {
      if (!o.phone || !(await sessionOpen(o.phone))) continue
      await sendWhatsAppText({
        to: o.phone,
        body: `${name} (${email}) zakłada konto z NIP-em firmy ${company.name}. Bez Twojej zgody nie widzi danych. Czeka na liście osób – zaznacz dostępy i zatwierdź: ${withCompany(`${appUrl()}${link}`, company.id)}`,
        companyId: company.id,
        companyName: company.name,
      })
    }
  }
}

/**
 * Formularz rejestracji: podany NIP należy do firmy z systemu. Konta nie zakładamy.
 * Automatycznie: wpis w dzienniku + superadmin + pytanie do właściciela, czy chce dodać tę osobę
 * (tylko gdy jest imię i poprawny e-mail; bez spamu przy powtórkach i zalewie prób).
 */
export async function handleSignupNipAttempt(
  company: { id: string; name: string },
  nip: string,
  person: {
    name: string | null
    email: string | null
    phone: string | null
    position?: string | null
    message?: string | null
  },
  meta: AttemptMeta,
): Promise<{ notified: boolean }> {
  const email = (person.email ?? '').trim().toLowerCase()
  const name = (person.name ?? '').trim().slice(0, 120)
  const hasContact = !!name && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  const attempt: NipAttempt = {
    company,
    nip,
    name: name || null,
    email: email || null,
    phone: (person.phone ?? '').trim().slice(0, 40) || null,
    position: cleanPosition(person.position),
    message: (person.message ?? '').trim().slice(0, 500) || null,
    source: 'register',
    joinRequested: hasContact,
    meta,
  }
  const { repeated, flood } = await reportNipAttempt(attempt)
  if (!hasContact) return { notified: false }
  // Osoba od razu na liście „Osoby z dostępem” jako oczekująca (bez konta i bez dostępu do danych)
  if (!flood) {
    await upsertPendingSignupRequest(company, {
      name,
      email,
      phone: attempt.phone ?? null,
      position: attempt.position ?? null,
      message: attempt.message ?? null,
    }).catch(e => console.error('[signup-attempt] prośba:', (e as Error).message))
  }
  if (!repeated && !flood) await notifyOwnersAboutSignupAttempt(attempt)
  // Powtórka z uzupełnioną funkcją / wiadomością: bez kolejnego e-maila, tylko dzwonek u właściciela
  else if (repeated && !flood && (attempt.position || attempt.message)) {
    const { error } = await createServiceRoleClient()
      .from('client_notifications')
      .insert({
        company_id: company.id,
        title: `${name} uzupełnił(a) prośbę o dostęp`,
        body:
          (attempt.position ? `Funkcja w firmie (wg tej osoby): ${attempt.position}\n` : '') +
          (attempt.message ? `Wiadomość: ${attempt.message}\n` : '') +
          `Prośba czeka w Dostępach firmy – zatwierdź z wybranymi uprawnieniami albo odrzuć.`,
        type: 'system',
        status: 'unread',
        metadata: { kind: 'signup_nip_attempt', email, link: '/client/my-accountants' },
      })
    if (error) console.error('[signup-attempt] dzwonek (uzupełnienie):', error.message)
  }
  return { notified: true }
}

/**
 * Oczekująca prośba osoby bez konta (rejestracja z NIP-em firmy z systemu). Jedna na adres i firmę:
 * powtórka tylko odświeża imię i telefon. Nie zakłada konta i nie daje żadnego dostępu –
 * dopiero właściciel zaznacza uprawnienia i zatwierdza (POST /api/team/requests/[id]).
 */
export async function upsertPendingSignupRequest(
  company: { id: string; name: string },
  person: { name: string; email: string; phone: string | null; position?: string | null; message?: string | null },
): Promise<'created' | 'updated' | 'member'> {
  const supabase = createServiceRoleClient()
  const email = person.email.trim().toLowerCase()
  const phone = normalizePhone(person.phone) ?? (person.phone?.trim() || null)

  // Ma już konto i jest w tej firmie – nie ma czego zatwierdzać
  const { data: user } = await supabase.from('users').select('id').ilike('email', exactILike(email)).limit(1)
  const userId = (user?.[0]?.id as string | undefined) ?? null
  if (userId) {
    const { data: link } = await supabase
      .from('company_users')
      .select('id')
      .eq('company_id', company.id)
      .eq('user_id', userId)
      .limit(1)
    if (link && link.length > 0) return 'member'
  }

  const { data: pending } = await supabase
    .from('company_invitations')
    .select('id')
    .eq('company_id', company.id)
    .eq('kind', 'request')
    .eq('status', 'pending')
    .ilike('email', exactILike(email))
    .limit(1)
  const existing = pending?.[0]?.id as string | undefined
  if (existing) {
    await supabase
      .from('company_invitations')
      .update({
        requester_name: person.name || null,
        ...(phone ? { requester_phone: phone } : {}),
        ...(person.position ? { requester_position: person.position } : {}),
        ...(person.message ? { message: person.message } : {}),
      })
      .eq('id', existing)
    return 'updated'
  }

  const { error } = await supabase.from('company_invitations').insert({
    company_id: company.id,
    kind: 'request',
    email,
    user_id: null,
    requester_name: person.name || null,
    requester_phone: phone,
    ...(person.position ? { requester_position: person.position } : {}),
    ...(person.message ? { message: person.message } : {}),
    created_by: null,
  })
  if (error && error.code !== '23505') throw new Error(error.message)
  return 'created'
}
