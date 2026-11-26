import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { isEmail } from '@/lib/personal/access'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { normalizePhone, sendSms, smsConfigured } from '@/lib/sms/send'

export const dynamic = 'force-dynamic'

const MISSING = 'Dostęp dla księgowej włączy się za chwilę (trwa aktualizacja bazy).'
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
const likeEsc = (s: string) => s.replace(/[%_\\]/g, m => `\\${m}`)

/**
 * GET /api/konto-prywatne/ksiegowe
 * - grants: komu właściciel dał dostęp do swojego konta prywatnego,
 * - advisors: nasze współpracujące księgowe (imię, miasto, online; bez e-maila i adresu),
 * - clients: osoby, które dały dostęp mnie (gdy jestem księgową),
 * - admin: pełna lista księgowych z e-mailem (tylko superadmin, do zarządzania).
 */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const supabase = createServiceRoleClient()
  const email = u.user.email.trim()
  const [grants, advisors, clients] = await Promise.all([
    supabase.from('personal_access_grants').select('id, advisor_email, advisor_name, advisor_id, status, created_at, revoked_at').eq('owner_user_id', u.user.id).order('created_at', { ascending: false }),
    supabase.from('tax_advisors').select(u.user.role === 'super_admin' ? '*' : 'id, name, city, online, bio').eq('active', true).order('city').order('name'),
    email
      ? supabase.from('personal_access_grants').select('id, owner_user_id, created_at').eq('status', 'active').ilike('advisor_email', likeEsc(email))
      : Promise.resolve({ data: [], error: null }),
  ])
  if (isMissingTable(grants.error) || isMissingTable(advisors.error)) return NextResponse.json({ ready: false, grants: [], advisors: [], clients: [] })
  const ownerIds = (clients.data ?? []).map(c => c.owner_user_id)
  const { data: owners } = ownerIds.length
    ? await supabase.from('personal_accounts').select('user_id, first_name, last_name').in('user_id', ownerIds)
    : { data: [] as { user_id: string; first_name: string | null; last_name: string | null }[] }
  const nameOf = new Map((owners ?? []).map(o => [o.user_id, [o.first_name, o.last_name].filter(Boolean).join(' ')]))
  let all: unknown[] | undefined
  if (u.user.role === 'super_admin') {
    const { data } = await supabase.from('tax_advisors').select('*').order('created_at', { ascending: false })
    all = data ?? []
  }
  return NextResponse.json(
    {
      ready: true,
      grants: grants.data ?? [],
      advisors: advisors.data ?? [],
      clients: (clients.data ?? []).map(c => ({ owner: c.owner_user_id, name: nameOf.get(c.owner_user_id) || 'Klient', since: c.created_at })),
      admin: all,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST
 * - { action: 'grant', email } albo { action: 'grant', advisor_id } – daję dostęp księgowej (własnej albo naszej),
 * - { action: 'revoke', id } – cofam dostęp,
 * - { action: 'advisor_save', id?, name, email, city, online, bio, active } – superadmin: lista naszych księgowych.
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const supabase = createServiceRoleClient()
  const body = await request.json().catch(() => ({}))
  const fail = (e: { message?: string; code?: string } | null) =>
    NextResponse.json({ error: isMissingTable(e) ? MISSING : e?.message || 'Nie udało się' }, { status: isMissingTable(e) ? 409 : 500 })

  if (body.action === 'grant') {
    const { data: account } = await supabase.from('personal_accounts').select('first_name, last_name').eq('user_id', u.user.id).maybeSingle()
    if (!account) return NextResponse.json({ error: 'Najpierw załóż konto prywatne' }, { status: 404 })
    let email: string
    let advisorId: string | null = null
    let advisorName: string | null = null
    if (body.advisor_id) {
      const { data: a, error } = await supabase.from('tax_advisors').select('id, name, email').eq('id', String(body.advisor_id)).eq('active', true).maybeSingle()
      if (error) return fail(error)
      if (!a) return NextResponse.json({ error: 'Nie znaleziono księgowej' }, { status: 404 })
      email = a.email
      advisorId = a.id
      advisorName = a.name
    } else {
      if (!isEmail(body.email)) return NextResponse.json({ error: 'Podaj poprawny e-mail księgowej' }, { status: 400 })
      email = String(body.email).trim().toLowerCase()
      advisorName = String(body.name ?? '').trim().slice(0, 120) || null
    }
    if (email.toLowerCase() === u.user.email.trim().toLowerCase()) return NextResponse.json({ error: 'To Twój własny e-mail. Dostęp daje się innej osobie, np. księgowej.' }, { status: 400 })
    const { data: existing } = await supabase.from('personal_access_grants').select('id').eq('owner_user_id', u.user.id).eq('status', 'active').ilike('advisor_email', likeEsc(email)).limit(1)
    if (existing?.length) return NextResponse.json({ ok: true, already: true })
    const { error } = await supabase
      .from('personal_access_grants')
      .insert({ owner_user_id: u.user.id, advisor_email: email, advisor_id: advisorId, advisor_name: advisorName })
    if (error) return fail(error)

    const who = [account.first_name, account.last_name].filter(Boolean).join(' ') || u.user.name || 'Twój klient'
    return NextResponse.json({ ok: true, ...(await sendInvite(request, email, who, u.user.email)) })
  }

  if (body.action === 'resend') {
    const { data: g } = await supabase.from('personal_access_grants').select('advisor_email').eq('id', String(body.id ?? '')).eq('owner_user_id', u.user.id).eq('status', 'active').maybeSingle()
    if (!g) return NextResponse.json({ error: 'Nie znaleziono dostępu' }, { status: 404 })
    const { data: account } = await supabase.from('personal_accounts').select('first_name, last_name').eq('user_id', u.user.id).maybeSingle()
    const who = [account?.first_name, account?.last_name].filter(Boolean).join(' ') || u.user.name || 'Twój klient'
    return NextResponse.json({ ok: true, ...(await sendInvite(request, g.advisor_email, who, u.user.email)) })
  }

  if (body.action === 'sms') {
    const { data: g } = await supabase.from('personal_access_grants').select('advisor_email').eq('id', String(body.id ?? '')).eq('owner_user_id', u.user.id).eq('status', 'active').maybeSingle()
    if (!g) return NextResponse.json({ error: 'Nie znaleziono dostępu' }, { status: 404 })
    const { data: account } = await supabase.from('personal_accounts').select('first_name, last_name').eq('user_id', u.user.id).maybeSingle()
    const who = [account?.first_name, account?.last_name].filter(Boolean).join(' ') || u.user.name || 'Twój klient'
    const link = `${request.nextUrl.origin}/prywatne?tab=ksiegowa`
    const text = `${who} daje Ci dostęp do swojego rozliczenia PIT w SuperKsięgowej. Zaloguj się adresem ${g.advisor_email}: ${link}`
    const phone = normalizePhone(body.phone)
    if (!phone || !smsConfigured()) return NextResponse.json({ ok: true, sent: false, text, phone })
    const r = await sendSms(phone, text)
    return NextResponse.json({ ok: true, sent: r.ok, error: r.ok ? null : r.error, text, phone })
  }

  if (body.action === 'revoke') {
    const { error } = await supabase
      .from('personal_access_grants')
      .update({ status: 'revoked', revoked_at: new Date().toISOString() })
      .eq('id', String(body.id ?? ''))
      .eq('owner_user_id', u.user.id)
      .eq('status', 'active')
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'advisor_save') {
    if (u.user.role !== 'super_admin') return NextResponse.json({ error: 'Tylko superadmin' }, { status: 403 })
    const name = String(body.name ?? '').trim().slice(0, 120)
    if (!name) return NextResponse.json({ error: 'Podaj imię i nazwisko' }, { status: 400 })
    if (!isEmail(body.email)) return NextResponse.json({ error: 'Podaj poprawny e-mail' }, { status: 400 })
    const row = {
      name,
      email: String(body.email).trim().toLowerCase(),
      city: String(body.city ?? '').trim().slice(0, 80) || null,
      online: body.online !== false,
      bio: String(body.bio ?? '').trim().slice(0, 500) || null,
      active: body.active !== false,
    }
    const { error } = body.id
      ? await supabase.from('tax_advisors').update(row).eq('id', String(body.id))
      : await supabase.from('tax_advisors').insert(row)
    if (error) return fail(error)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Nieznana akcja' }, { status: 400 })
}

/** Nadawca bez nazwy wyświetlanej, np. „faktury@mojasuperksiegowa.pl”. */
function senderAddress(): string | null {
  const from = process.env.EMAIL_FROM
  if (!from) return null
  return from.match(/<([^>]+)>/)?.[1] ?? from.trim()
}

/** Wysyła zaproszenie do księgowej. Zwraca, czy poszło, z jakiego adresu i ewentualny powód błędu. */
async function sendInvite(request: NextRequest, email: string, who: string, replyTo: string | null | undefined) {
  if (!emailConfigured()) {
    console.error('[ksiegowe] zaproszenie nie wysłane: brak RESEND_API_KEY albo EMAIL_FROM')
    return { mailed: false, mail_error: 'Wysyłka e-maili nie jest skonfigurowana na serwerze.', from: null, link: `${request.nextUrl.origin}/prywatne?tab=ksiegowa` }
  }
  const url = `${request.nextUrl.origin}/prywatne?tab=ksiegowa`
  const r = await sendEmail({
    to: [email],
    subject: `${who} udostępnia Ci swoje rozliczenie PIT`,
    html: `<p>Dzień dobry,</p><p><strong>${esc(who)}</strong> dał(a) Ci dostęp do swojego prywatnego konta podatkowego w SuperKsięgowej, żebyś pomogła w rozliczeniu PIT.</p><p>Zaloguj się albo załóż konto na ten adres e-mail (${esc(email)}) i otwórz: <a href="${url}">${url}</a> (zakładka „Moja księgowa”, sekcja „Klienci”).</p><p>Widzisz tylko dokumenty i zeznania tej osoby. Właściciel może cofnąć dostęp w każdej chwili.</p>`,
    replyTo: replyTo || null,
  })
  if ('error' in r) {
    console.error('[ksiegowe] zaproszenie nie wysłane:', r.error)
    return { mailed: false, mail_error: r.error, from: senderAddress(), link: url }
  }
  console.log('[ksiegowe] zaproszenie wysłane', r.id)
  return { mailed: true, mail_error: null, from: senderAddress(), link: url }
}
