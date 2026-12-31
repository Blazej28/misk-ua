import crypto from 'crypto'
import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { appUrl, newCompanyUserId, trySendEmail } from '@/lib/team-server'
import { accountantCompanyIds } from '@/lib/auth/company-access'
import { logAccessEvent } from '@/lib/access-history'
import { sendOrQueueWhatsApp } from '@/lib/whatsapp/send'
import { PHONE_CC } from '@/lib/country'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import { sendPushToUser } from '@/lib/push/send'
import type { SessionUser } from '@/lib/session'
import { EMAIL_OK, INVITE_DAYS, inviteEmailText, invitePhoneText, smsDigits } from './client-core'

/** Link otwierający WhatsApp z gotową wiadomością (numer krajowy dostaje kierunkowy kraju wersji). */
function whatsappLink(phone: string | null | undefined, text: string): string | null {
  let d = String(phone ?? '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (d.length === 9) d = `${PHONE_CC}${d}`
  return d.length >= 10 ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : null
}

/**
 * Panel Bomba: zaproszenie właściciela firmy założonej przez biuro (tabela client_owner_invites, skrypt 413).
 * Link /join-klient/<token> e-mailem i/lub WhatsAppem; zgłoszenie z linku czeka na potwierdzenie księgowej.
 */

export const INVITES_MISSING =
  'Zaproszenia klientów czekają na uruchomienie skryptu bazy 413-klient-od-starego-biura.sql (uruchomi się sam po scaleniu).'

export function invitesDbError(err: { code?: string; message?: string }) {
  if (isMissingTable(err)) return NextResponse.json({ error: INVITES_MISSING, missing: true }, { status: 503 })
  return NextResponse.json({ error: safeErrorText(err.message) }, { status: safeErrorStatus(err.message) })
}

export const INVITE_COLS =
  'id, owner_name, email, phone, status, email_sent, sms_sent, claimed_name, claimed_email, claimed_phone, claimed_at, decided_at, created_at, expires_at'

/** Zaprasza i potwierdza właściciela: Księgowa tej firmy, Właściciel, Administrator albo superadmin. */
export function canInviteOwner(role: string | null, roles: string[] | undefined, isSuperAdmin: boolean): boolean {
  if (isSuperAdmin) return true
  const all = new Set([...(roles ?? []), role ?? ''])
  return all.has('accountant') || all.has('accountant_admin') || all.has('company_owner') || all.has('company_admin')
}

/**
 * Rolę Właściciel z linku potwierdza Księgowa tej firmy albo superadmin (nie Administrator: inaczej Administrator
 * mógłby nadać ją sobie lub drugiemu własnemu kontu, a Właściciela nadaje tylko Właściciel albo superadmin).
 */
export function canConfirmOwner(role: string | null, roles: string[] | undefined, isSuperAdmin: boolean): boolean {
  if (isSuperAdmin) return true
  const all = new Set([...(roles ?? []), role ?? ''])
  return all.has('accountant') || all.has('accountant_admin')
}

const last9 = (v: unknown) =>
  String(v ?? '')
    .replace(/\D/g, '')
    .slice(-9)

/** Konto z linku ma e-mail albo telefon (9 ostatnich cyfr), na który wysłano zaproszenie. */
export function contactMatches(inv: {
  email?: unknown
  phone?: unknown
  claimed_email?: unknown
  claimed_phone?: unknown
}): boolean {
  const e1 = String(inv.email ?? '')
    .trim()
    .toLowerCase()
  const e2 = String(inv.claimed_email ?? '')
    .trim()
    .toLowerCase()
  if (e1 && e1 === e2) return true
  const p1 = last9(inv.phone)
  return p1.length === 9 && p1 === last9(inv.claimed_phone)
}

/** Zaproszenia właściciela (e-mail/WhatsApp wysyłane z MiSK) na osobę na dobę. */
export const OWNER_INVITES_PER_DAY = 50

export async function createOwnerInvite(o: {
  companyId: string
  companyName: string
  user: SessionUser
  ownerName: string | null
  email: string | null
  phone: string | null
}): Promise<
  | {
      ok: true
      invite: Record<string, unknown>
      link: string
      emailSent: boolean
      whatsappSent: boolean
      whatsappLink: string | null
    }
  | { ok: false; status: number; error: string; missing?: boolean }
> {
  const email = o.email?.trim().toLowerCase() || null
  const phone = o.phone?.trim() || null
  if (!email && !phone) return { ok: false, status: 400, error: 'Podaj e-mail albo telefon klienta' }
  if (email && !EMAIL_OK(email)) return { ok: false, status: 400, error: 'Nieprawidłowy adres e-mail' }
  const digits = phone ? smsDigits(phone) : null
  if (phone && !digits) return { ok: false, status: 400, error: 'Nieprawidłowy numer telefonu' }
  // Limit wysyłek: wiadomości idą z adresu i numeru WhatsApp MiSK (koszt szablonów, ryzyko wysyłek podszywających się pod MiSK)
  if (await keyRateLimited('bomba-zaproszenie', o.user.id, OWNER_INVITES_PER_DAY, 86_400_000))
    return { ok: false, status: 429, error: 'Dzienny limit zaproszeń. Spróbuj jutro albo napisz do nas.' }

  const db = createServiceRoleClient()
  // Poprzednie nierozpatrzone zaproszenia tej firmy wycofujemy (jeden ważny link naraz – także zgłoszone, a jeszcze
  // niepotwierdzone: dwa zgłoszenia potwierdzone naraz dałyby firmie dwóch różnych właścicieli)
  const prev = await db
    .from('client_owner_invites')
    .update({ status: 'revoked', decided_by: o.user.id, decided_at: new Date().toISOString() })
    .eq('company_id', o.companyId)
    .in('status', ['pending', 'claimed'])
  if (prev.error) {
    if (isMissingTable(prev.error)) return { ok: false, status: 503, error: INVITES_MISSING, missing: true }
    return { ok: false, status: 500, error: safeErrorText(prev.error.message) }
  }

  const token = crypto.randomBytes(24).toString('base64url')
  const link = `${appUrl()}/join-klient/${token}`
  const { data: inv, error } = await db
    .from('client_owner_invites')
    .insert({
      company_id: o.companyId,
      token,
      owner_name: o.ownerName?.trim().slice(0, 200) || null,
      email,
      phone: digits ? `+${digits}` : null,
      created_by: o.user.id,
      expires_at: new Date(Date.now() + INVITE_DAYS * 86400000).toISOString(),
    })
    .select(INVITE_COLS)
    .single()
  if (error) {
    if (isMissingTable(error)) return { ok: false, status: 503, error: INVITES_MISSING, missing: true }
    return { ok: false, status: 500, error: safeErrorText(error.message) }
  }

  let emailSent = false
  if (email) {
    emailSent = await trySendEmail(
      [email],
      `Ваша компанія ${o.companyName} у програмі MiSK – створіть обліковий запис`,
      inviteEmailText({ company: o.companyName, person: o.user.name, days: INVITE_DAYS }),
      { label: 'Створити обліковий запис', url: link },
    )
  }
  // Telefon: zaproszenie na WhatsApp z numeru MiSK. Nowy numer nie pisał do MiSKi, więc najpierw idzie zatwierdzony
  // szablon „czeka na Ciebie wiadomość”, a treść z linkiem przychodzi, gdy właściciel kliknie przycisk albo odpisze.
  let whatsappSent = false
  let waLink: string | null = null
  if (digits) {
    const text = invitePhoneText({ person: o.user.name, company: o.companyName, link })
    const r = await sendOrQueueWhatsApp({
      to: `+${digits}`,
      body: text,
      companyId: o.companyId,
      companyName: o.companyName,
      userName: o.ownerName,
      senderLabel: 'бухгалтерського бюро Вашої компанії',
      action: 'zaproszenie-wlasciciela',
    }).catch(e => ({ ok: false as const, error: String(e), queued: false }))
    whatsappSent = r.ok
    if (!r.ok) console.error('[przeniesienie] WhatsApp:', r.error)
    // Bez WhatsAppa MiSK (albo gdy nie poszło): link otwiera WhatsApp księgowej z gotową treścią
    if (!whatsappSent) waLink = whatsappLink(digits, text)
  }
  await db
    .from('client_owner_invites')
    .update({ email_sent: emailSent, sms_sent: whatsappSent })
    .eq('id', (inv as { id: string }).id)
  return {
    ok: true,
    invite: { ...(inv as Record<string, unknown>), email_sent: emailSent, sms_sent: whatsappSent },
    link,
    emailSent,
    whatsappSent,
    whatsappLink: waLink,
  }
}

/** Powiadomienie księgowej (dzwonek w firmie + e-mail do autora zaproszenia), że klient kliknął link. */
export async function notifyInviteClaimed(o: {
  companyId: string
  companyName: string
  createdBy: string | null
  claimant: { name: string; email: string }
}) {
  const db = createServiceRoleClient()
  const title = `Клієнт хоче приєднатися: ${o.claimant.name}`
  const body =
    `${o.claimant.name} (${o.claimant.email}) перейшов(-ла) за запрошенням до компанії ${o.companyName}. ` +
    `Підтвердьте на екрані перенесення даних, що це власник цієї компанії – лише тоді відкриється доступ.`
  const { error } = await db.from('client_notifications').insert({
    company_id: o.companyId,
    title,
    body,
    type: 'system',
    status: 'unread',
    metadata: { kind: 'owner_invite_claimed', link: '/przeniesienie' },
  })
  if (error) console.error('[przeniesienie] dzwonek:', error.message)
  if (o.createdBy) {
    const { data: u } = await db.from('users').select('email').eq('id', o.createdBy).maybeSingle()
    if (u?.email)
      await trySendEmail([u.email as string], title, body, {
        label: 'Підтвердити власника',
        url: `${appUrl()}/przeniesienie?company=${encodeURIComponent(o.companyId)}`,
      })
  }
}

export async function companyHasOwner(companyId: string): Promise<boolean> {
  const { count, error } = await createServiceRoleClient()
    .from('company_users')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('role', 'company_owner')
  // Błąd odczytu nie może wyglądać jak „firma bez właściciela”
  if (error) throw new Error(error.message)
  return (count ?? 0) > 0
}

/**
 * Zgłoszenie z linku → rola Właściciel. Najpierw zaproszenie „zgłoszone” → „potwierdzone” jednym warunkowym zapisem:
 * równoległe „To nie ta osoba” albo drugie potwierdzenie nie nada roli (wygrywa jedno). Dopiero potem rola.
 */
export async function grantOwnerFromInvite(o: {
  companyId: string
  inviteId: string
  claimant: { id: string; name: string | null; email: string | null }
  actor: { id: string; name: string | null }
  source?: string
}): Promise<{ ok: boolean; error?: { code?: string; message?: string } }> {
  const db = createServiceRoleClient()
  const { data: flipped, error } = await db
    .from('client_owner_invites')
    .update({ status: 'confirmed', decided_by: o.actor.id, decided_at: new Date().toISOString() })
    .eq('id', o.inviteId)
    .eq('status', 'claimed')
    .select('id')
  if (error) return { ok: false, error }
  if (!flipped?.length) return { ok: false }
  // Gdy osoba już jest w firmie, podnosimy rolę wiersza bez roli Księgowa
  const { data: rows } = await db.from('company_users').select('id, role, user_id').eq('company_id', o.companyId)
  const has = ((rows ?? []) as { id: string; role: string; user_id: string }[]).filter(r => r.user_id === o.claimant.id)
  if (!has.some(r => r.role === 'company_owner')) {
    const other = has.find(r => r.role !== 'accountant' && r.role !== 'accountant_admin')
    const { error: e } = other
      ? await db.from('company_users').update({ role: 'company_owner', permissions: [] }).eq('id', other.id)
      : await db.from('company_users').insert({
          id: newCompanyUserId(),
          company_id: o.companyId,
          user_id: o.claimant.id,
          role: 'company_owner',
          permissions: [],
        })
    if (e) {
      // Rola nie zapisała się: zgłoszenie wraca do „zgłoszone”, można spróbować ponownie
      await db
        .from('client_owner_invites')
        .update({ status: 'claimed', decided_by: null, decided_at: null })
        .eq('id', o.inviteId)
      return { ok: false, error: e }
    }
  }
  await logAccessEvent({
    companyId: o.companyId,
    action: 'granted',
    actor: o.actor,
    target: { userId: o.claimant.id, name: o.claimant.name, email: o.claimant.email },
    role: 'company_owner',
    details: { source: o.source ?? 'panel_bomba_owner_invite', invite_id: o.inviteId },
  })
  return { ok: true }
}

/**
 * Właściciel wchodzi od razu, bez potwierdzania (decyzja właściciela MiSK, 29.12.2026): konto ma dokładnie ten
 * e-mail, na który poszło zaproszenie, firma nie ma właściciela, a osoba nie jest autorem zaproszenia ani księgową
 * z tego samego biura. Sam telefon nie wystarcza – numeru nie sprawdzamy. Adres musi być potwierdzony kodem z e-maila
 * (trasa join-klient), a superadmin dostaje powiadomienie o każdym takim wejściu (decyzja z 30.12.2026, SEC-07).
 */
export async function ownerJoinsAtOnce(o: {
  companyId: string
  inviteEmail: string | null
  createdBy: string | null
  user: { id: string; email: string }
}): Promise<boolean> {
  const mail = (o.inviteEmail ?? '').trim().toLowerCase()
  if (!mail || mail !== o.user.email.trim().toLowerCase() || o.createdBy === o.user.id) return false
  const [mine, office, owner] = await Promise.all([
    accountantCompanyIds(o.user.id),
    o.createdBy ? accountantCompanyIds(o.createdBy) : Promise.resolve([] as string[]),
    companyHasOwner(o.companyId),
  ])
  const shared = new Set([...office, o.companyId])
  return !owner && !mine.some(id => shared.has(id))
}

/**
 * Superadmin dowiaduje się o każdym Właścicielu, który wszedł od razu z linku od księgowej (SEC-07): e-mail i push.
 * Księgowa mogła podać własny drugi adres, więc w treści jest też, kto wysłał zaproszenie.
 */
export async function notifyOwnerJoinedAtOnce(o: {
  companyName: string
  createdBy: string | null
  owner: { name: string; email: string }
}): Promise<void> {
  const db = createServiceRoleClient()
  const [admins, inviter] = await Promise.all([
    db.from('users').select('id, email').eq('role', 'super_admin').limit(10),
    o.createdBy
      ? db.from('users').select('name, email').eq('id', o.createdBy).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  if (admins.error) throw new Error(admins.error.message)
  const list = (admins.data ?? []) as { id: string; email: string | null }[]
  const by = inviter.data as { name: string | null; email: string | null } | null
  const title = `Nowy właściciel firmy ${o.companyName}`
  const text =
    `${o.owner.name} (${o.owner.email}) ma od teraz pełne prawa właściciela firmy ${o.companyName}. ` +
    `Dołączył(a) od razu z zaproszenia i potwierdził(a) adres e-mail kodem.\n\n` +
    `Zaproszenie wysłał(a): ${by ? `${by.name ?? 'Księgowa'} (${by.email ?? 'brak adresu'})` : 'nie wiadomo kto'}.\n\n` +
    `Jeśli adres właściciela wygląda na drugi adres księgowej, sprawdź to i odbierz tej osobie dostęp do firmy.`
  await Promise.all([
    trySendEmail(
      list.map(a => a.email).filter((e): e is string => !!e),
      title,
      text,
      {
        label: 'Otwórz panel superadmina',
        url: `${appUrl()}/nimda`,
      },
    ),
    ...list.map(a =>
      sendPushToUser(a.id, {
        title,
        body: `${o.owner.name} (${o.owner.email})`,
        url: '/nimda',
        tag: 'owner-joined',
      }).catch(() => 0),
    ),
  ])
}
