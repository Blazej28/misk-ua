import { createServiceRoleClient } from '@/lib/supabase/server'
import { appUrl, teamManagerEmails, trySendEmail } from '@/lib/team-server'
import { sendPushToUser } from '@/lib/push/send'
import { sendWhatsAppText, sessionOpen, twilioConfigured } from '@/lib/whatsapp/send'

/**
 * Prośba o dołączenie do istniejącej firmy (ten sam NIP).
 *
 * Zasada bezpieczeństwa: podanie NIP-u firmy, która już jest w systemie, NIGDY nie daje dostępu do jej danych.
 * Powstaje tylko prośba do właściciela; dostęp (rola i zakres) nadaje właściciel albo administrator
 * w „Użytkownicy i uprawnienia”. Do tego czasu nowa osoba ma wyłącznie własne, puste konto.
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
export async function findCompanyByNip(nip: string): Promise<{ id: string; name: string } | null> {
  const clean = nip.replace(/\D/g, '')
  if (clean.length !== 10) return null
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('id, name, created_at')
    .eq('nip', clean)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(1)
  const c = data?.[0]
  return c ? { id: c.id as string, name: c.name as string } : null
}

/** Tworzy prośbę o dostęp do firmy i powiadamia właściciela. Nie dodaje nikogo do firmy. */
export async function requestJoinCompany(
  company: { id: string; name: string },
  user: JoinRequester,
  message?: string | null,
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
  const { error } = await supabase.from('company_invitations').insert({
    company_id: company.id,
    kind: 'request',
    email: user.email.toLowerCase(),
    user_id: user.id,
    message: msg,
    created_by: user.id,
  })
  if (error) {
    // unikalny indeks: prośba tej osoby do tej firmy już czeka
    if (error.code === '23505') return { status: 'already_pending', companyId: company.id, companyName: company.name }
    return { status: 'error', error: error.message }
  }

  await notifyOwnersAboutJoinRequest(company, user, msg).catch(e =>
    console.error('[join-request] powiadomienie:', (e as Error).message),
  )
  return { status: 'created', companyId: company.id, companyName: company.name }
}

/** Właściciele firmy (pierwszy założyciel i kolejni właściciele); gdy ich nie ma – osoby zarządzające zespołem. */
async function ownersOf(companyId: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('user_id, role, users:user_id (id, email, phone)')
    .eq('company_id', companyId)
    .in('role', ['company_owner', 'owner'])
  return ((data ?? []) as unknown as { user_id: string; users: { id: string; email: string | null; phone: string | null } | null }[])
    .map(r => r.users)
    .filter((u): u is { id: string; email: string | null; phone: string | null } => !!u)
}

export async function notifyOwnersAboutJoinRequest(
  company: { id: string; name: string },
  user: JoinRequester,
  message: string | null,
) {
  const supabase = createServiceRoleClient()
  const owners = await ownersOf(company.id)
  const link = '/users'
  const title = `Prośba o dostęp: ${user.name}`
  const text =
    `${user.name} (${user.email}) podał(a) NIP Twojej firmy ${company.name} i prosi o dołączenie do niej.` +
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
    url: `${appUrl()}${link}`,
  })

  // 3) Powiadomienie push na urządzenia właściciela
  await Promise.all(
    owners.map(o =>
      sendPushToUser(o.id, { title, body: `${user.name} prosi o dostęp do ${company.name}`, url: link, tag: 'join-request' }).catch(
        () => 0,
      ),
    ),
  )

  // 4) WhatsApp, jeśli właściciel ma numer (Meta pozwala na zwykły tekst tylko w 24 h od jego ostatniej wiadomości)
  if (twilioConfigured()) {
    for (const o of owners) {
      if (!o.phone) continue
      if (!(await sessionOpen(o.phone))) continue
      await sendWhatsAppText({
        to: o.phone,
        body:
          `${user.name} (${user.email}) prosi o dostęp do firmy ${company.name}. ` +
          `Bez Twojej zgody nie zobaczy danych firmy. Rozpatrz: ${appUrl()}${link}`,
        companyId: company.id,
        companyName: company.name,
      })
    }
  }
}
