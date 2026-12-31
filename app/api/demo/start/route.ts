import { normalizeUaPhone } from '@/lib/country/ua/phone'
import { NextRequest, NextResponse, after } from 'next/server'
import { DEMO_OWNER_COOKIE, DEMO_RETURN_COOKIE } from '@/lib/auth/session-token'
import bcrypt from 'bcryptjs'
import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { SESSION_COOKIE, signSession } from '@/lib/auth/session-token'
import { rememberToMs } from '@/lib/session'
import { clientIp, hashIp } from '@/lib/visitor-chat/core'
import { isDemoKind } from '@/lib/demo/kinds'
import { notifyDemoLead } from '@/lib/demo/notify'
import { createDemoCompany, createDemoOffice } from '@/lib/demo/server'
import { LANG_COOKIE, cleanUiLanguage } from '@/lib/i18n/core'
import { emailCodesAvailable, markEmailCodeUsed, requestEmailCode, verifyEmailCode } from '@/lib/auth/email-code'
import { AUTH_T } from '@/lib/auth/auth-texts'
import { loginClientIp } from '@/lib/auth/login-throttle'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'no-store' }
const err = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ success: false, error, ...extra }, { status, headers: NO_STORE })

const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/**
 * POST /api/demo/start { name, email, phone, password, companyName?, kind, consent }
 * „Wypróbuj demo”: zapisuje lead, zakłada konto demo z własną kopią firmy demo
 * (właściciel) i od razu loguje. Konto demo niczego nie wysyła na zewnątrz (lib/demo/guard.ts).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return err(400, 'Немає даних')
  const name = str(body.name, 120)
  const email = str(body.email, 200).toLowerCase()
  const phoneRaw = str(body.phone, 40)
  const password = typeof body.password === 'string' ? body.password : ''
  const companyName = str(body.companyName, 200) || null
  const kind = body.kind
  if (!name) return err(400, 'Вкажіть ім’я та прізвище')
  if (!EMAIL_RE.test(email)) return err(400, 'Вкажіть правильну адресу e-mail')
  const phone = normalizeUaPhone(phoneRaw)
  if (!phone) return err(400, 'Вкажіть номер телефону (наприклад, 050 123 45 67)')
  if (password.length < 8) return err(400, 'Пароль має містити щонайменше 8 символів')
  if (!isDemoKind(kind)) return err(400, 'Оберіть демо')
  if (body.consent !== true) return err(400, 'Позначте згоду на зв’язок щодо програми')

  const supabase = createServiceRoleClient()
  const ipHash = hashIp(clientIp(request.headers))

  // Limit: najwyżej 5 nowych kont demo z jednego adresu IP na godzinę
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString()
  const recent = await supabase
    .from('demo_leads')
    .select('id', { count: 'exact', head: true })
    .eq('ip_hash', ipHash)
    .gte('created_at', hourAgo)
  if (recent.error) return err(503, 'Демо ще не ввімкнене')
  if ((recent.count ?? 0) >= 5) return err(429, 'Забагато спроб з цієї адреси. Спробуйте через годину.')

  // Kod przed sprawdzeniem, czy konto istnieje: formularza demo nie da się użyć do sprawdzania cudzych adresów.
  // Adres potwierdzony kodem z e-maila: tylko wtedy konto demo blokuje wysyłki na ten adres (lib/demo/guard.ts).
  // Bez kodu ktoś mógłby założyć demo na cudzy adres i zablokować tej osobie maile z prawdziwych firm (I-01).
  let emailCodeId: string | null = null
  if (emailCodesAvailable()) {
    const code = typeof body.emailCode === 'string' ? body.emailCode : ''
    if (!code) {
      const sent = await requestEmailCode('register', email, loginClientIp(request.headers), true, {
        lang: cleanUiLanguage(request.cookies.get(LANG_COOKIE)?.value),
      })
      if (!sent.ok) return err(sent.status, sent.error, { needsEmailCode: true })
      return NextResponse.json(
        { success: false, needsEmailCode: true, message: AUTH_T.codeSent },
        { status: 202, headers: NO_STORE },
      )
    }
    if (await ipRateLimited('email-code-verify', request.headers, 20, 15 * 60 * 1000))
      return err(429, AUTH_T.codeTooMany, { needsEmailCode: true })
    const v = await verifyEmailCode('register', email, code, false)
    if (!v.ok) return err(400, v.error, { needsEmailCode: true })
    emailCodeId = v.id
  }

  const pattern = email.replace(/[\\%_*]/g, m => '\\' + m)
  const { data: existing } = await supabase.from('users').select('id, is_demo').ilike('email', pattern).limit(1)
  if (existing && existing.length) {
    return err(409, 'Акаунт з цією адресою вже існує. Увійдіть, а якщо це демо-акаунт, там можна обрати інше демо.', {
      code: 'email_taken',
    })
  }

  // Konto demo nie dostaje numeru telefonu: numer z formularza zostaje w demo_leads (kontakt w sprawie programu).
  // Numer niepotwierdzony mógłby być cudzy i blokować tej osobie WhatsAppy z prawdziwych firm (I-01).
  // Własny numer do rozmów z MiSKĄ osoba doda w demo przez „Dodaj mój numer” (z kodem z telefonu).
  const accountPhone: string | null = null

  const userId = `user-demo-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`
  const now = new Date().toISOString()
  const userRow = {
    id: userId,
    email,
    name,
    phone: accountPhone,
    role: 'company_owner',
    password_hash: await bcrypt.hash(password, 12),
    is_demo: true,
    ...(emailCodeId ? { demo_verified_at: now } : {}),
    created_at: now,
    updated_at: now,
    last_login_at: now,
  }
  let { error: userError } = await supabase.from('users').insert(userRow)
  if (userError && /demo_verified_at/.test(userError.message)) {
    // baza bez kolumny z migracji 336 – konto bez znacznika potwierdzenia
    const { demo_verified_at: _v, ...rest } = userRow as typeof userRow & { demo_verified_at?: string }
    ;({ error: userError } = await supabase.from('users').insert(rest))
  }
  if (userError) {
    console.error('[demo/start] user:', userError.message)
    return err(500, 'Не вдалося створити демо-акаунт')
  }
  if (emailCodeId) await markEmailCodeUsed(emailCodeId)

  const { data: lead } = await supabase
    .from('demo_leads')
    .insert({
      user_id: userId,
      name,
      email,
      phone,
      company_name: companyName,
      demo_kind: kind,
      consent_contact: true,
      ip_hash: ipHash,
      user_agent: (request.headers.get('user-agent') ?? '').slice(0, 300),
    })
    .select('id')
    .single()

  let companyId: string
  try {
    // Biuro rachunkowe: kilka firm-klientów, osoba wchodzi jako księgowa
    companyId =
      kind === 'biuro' ? (await createDemoOffice(userId)).companyId : (await createDemoCompany(userId, kind)).companyId
  } catch (e) {
    console.error('[demo/start] seed:', (e as Error).message)
    await supabase.from('users').delete().eq('id', userId)
    return err(500, 'Не вдалося підготувати демо-дані. Спробуйте ще раз за хвилину.')
  }

  after(() =>
    notifyDemoLead({ name, email, phone, companyName, kind }).catch(e =>
      console.error('[demo/start] notify:', (e as Error).message),
    ),
  )

  const maxAge = rememberToMs('30d')
  const token = signSession({ uid: userId, role: 'company_owner', exp: Date.now() + maxAge, demo: true })
  const res = NextResponse.json(
    {
      success: true,
      companyId,
      accountant: kind === 'biuro',
      leadId: lead?.id ?? null,
      user: {
        id: userId,
        email,
        name,
        role: 'company_owner',
        phone: accountPhone,
        has_companies: true,
        is_demo: true,
        created_at: now,
        updated_at: now,
      },
      expiresAt: Date.now() + maxAge,
    },
    { headers: NO_STORE },
  )
  // Nowe logowanie kończy ewentualny powrót z demo poprzedniej osoby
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
