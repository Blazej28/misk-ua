import { NextRequest, NextResponse, after } from 'next/server'
import bcrypt from 'bcryptjs'
import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizeUaPhone } from '@/lib/country/ua/phone'
import { DEMO_OWNER_COOKIE, DEMO_RETURN_COOKIE, SESSION_COOKIE, signSession } from '@/lib/auth/session-token'
import { rememberToMs } from '@/lib/session'
import { clientIp, hashIp } from '@/lib/visitor-chat/core'
import { isDemoKind } from '@/lib/demo/kinds'
import { notifyDemoLead } from '@/lib/demo/notify'
import { createDemoCompany, createDemoOffice } from '@/lib/demo/server'
import {
  GUEST_EMAIL_DOMAIN,
  GUEST_EMAIL_PREFIX,
  GUEST_LEAD_NAME,
  GUEST_NAME,
  guestDemoEmail,
  guestGlobalPerHour,
  parseGuestContact,
} from '@/lib/demo/guest'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'no-store' }
const err = (status: number, error: string) =>
  NextResponse.json({ success: false, error }, { status, headers: NO_STORE })

/** Najwięcej nowych kont gości demo z jednego adresu IP na godzinę. */
const GUEST_PER_IP_HOUR = 10

/**
 * POST /api/demo/guest { kind, contact?, consent?, needs? }
 * Demo bez rejestracji: bez imienia, e-maila, hasła i kodu. Zakłada anonimowe konto demo (lib/demo/guest.ts)
 * z własną kopią firmy demo i od razu loguje. Kontakt (e-mail albo telefon) jest dobrowolny – podany
 * wymaga zgody i trafia tylko do leadów (panel superadmina → Leady z demo), nie do konta demo.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return err(400, 'Немає даних')
  const kind = body.kind
  if (!isDemoKind(kind)) return err(400, 'Оберіть демо')
  const contactRaw = typeof body.contact === 'string' ? body.contact.slice(0, 200) : ''
  const contact = parseGuestContact(contactRaw, normalizeUaPhone)
  if (!contact) return err(400, 'Введіть правильний e-mail або номер телефону (або залиште поле порожнім)')
  const hasContact = !!(contact.email || contact.phone)
  if (hasContact && body.consent !== true)
    return err(400, 'Позначте згоду на контакт або залиште поле контакту порожнім')

  // Opis firmy trafia tu tylko do e-maila o kontakcie; w leadzie zapisuje go zaraz potem /api/demo/personalize
  const needs = typeof body.needs === 'string' ? body.needs.trim().slice(0, 2000) : ''

  const supabase = createServiceRoleClient()
  const ipHash = hashIp(clientIp(request.headers))
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString()
  const recent = await supabase
    .from('demo_leads')
    .select('id', { count: 'exact', head: true })
    .eq('ip_hash', ipHash)
    .gte('created_at', hourAgo)
  if (recent.error) return err(503, 'Демо ще не ввімкнено')
  if ((recent.count ?? 0) >= GUEST_PER_IP_HOUR) return err(429, 'Za dużo prób z tego adresu. Spróbuj za godzinę.')
  // Limit całej platformy (G-01): wiele adresów IP nie założy dowolnie wielu kont z firmą demo i MiSKą.
  // Błąd odczytu zamyka wejście – bez pewności co do limitu nie zakładamy konta.
  const guests = await supabase
    .from('users')
    .select('id', { count: 'exact', head: true })
    .eq('is_demo', true)
    .like('email', `${GUEST_EMAIL_PREFIX}%${GUEST_EMAIL_DOMAIN}`)
    .gte('created_at', hourAgo)
  if (guests.error) return err(503, 'Демо тимчасово недоступне. Спробуйте за кілька хвилин.')
  if ((guests.count ?? 0) >= guestGlobalPerHour())
    return err(429, 'Зараз демо дуже завантажене. Спробуйте за кілька хвилин або створіть безкоштовний акаунт.')

  const userId = `user-demo-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`
  const email = guestDemoEmail()
  const now = new Date().toISOString()
  const { error: userError } = await supabase.from('users').insert({
    id: userId,
    email,
    name: GUEST_NAME,
    phone: null,
    role: 'company_owner',
    // Hasła nikt nie zna: do demo gościa wraca się w tej samej przeglądarce (ciasteczko sesji)
    password_hash: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10),
    is_demo: true,
    created_at: now,
    updated_at: now,
    last_login_at: now,
  })
  if (userError) {
    console.error('[demo/guest] user:', userError.message)
    return err(500, 'Nie udało się otworzyć demo. Spróbuj ponownie za chwilę.')
  }

  const { error: leadError } = await supabase.from('demo_leads').insert({
    user_id: userId,
    name: hasContact ? contact.email || contact.phone! : GUEST_LEAD_NAME,
    email: contact.email ?? '',
    phone: contact.phone,
    company_name: null,
    demo_kind: kind,
    consent_contact: hasContact,
    ip_hash: ipHash,
    user_agent: (request.headers.get('user-agent') ?? '').slice(0, 300),
  })
  // Lead liczy limit na IP: bez niego konto wycofujemy, inaczej limit dałoby się obejść
  if (leadError) {
    console.error('[demo/guest] lead:', leadError.message)
    await supabase
      .from('users')
      .delete()
      .eq('id', userId)
      .then(({ error }) => error && console.error('[demo/guest] wycofanie konta:', userId, error.message))
    return err(500, 'Nie udało się otworzyć demo. Spróbuj ponownie za chwilę.')
  }

  let companyId: string
  try {
    companyId =
      kind === 'biuro' ? (await createDemoOffice(userId)).companyId : (await createDemoCompany(userId, kind)).companyId
  } catch (e) {
    console.error('[demo/guest] seed:', (e as Error).message)
    await supabase
      .from('users')
      .delete()
      .eq('id', userId)
      .then(({ error }) => error && console.error('[demo/guest] wycofanie konta:', userId, error.message))
    return err(500, 'Nie udało się przygotować danych demo. Spróbuj ponownie za chwilę.')
  }

  if (hasContact) {
    after(() =>
      notifyDemoLead({
        name: contact.email || contact.phone!,
        email: contact.email ?? '—',
        phone: contact.phone,
        companyName: null,
        kind,
        needs: needs || null,
      }).catch(e => console.error('[demo/guest] notify:', (e as Error).message)),
    )
  }

  const maxAge = rememberToMs('30d')
  const token = signSession({ uid: userId, role: 'company_owner', exp: Date.now() + maxAge, demo: true })
  const res = NextResponse.json(
    { success: true, companyId, accountant: kind === 'biuro', userId },
    { headers: NO_STORE },
  )
  res.cookies.set(DEMO_RETURN_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  res.cookies.set(DEMO_OWNER_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(maxAge / 1000),
  })
  return res
}
