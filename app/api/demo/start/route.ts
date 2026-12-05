import { NextRequest, NextResponse, after } from 'next/server'
import bcrypt from 'bcryptjs'
import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizeUaPhone } from '@/lib/country/ua/phone'
import { SESSION_COOKIE, signSession } from '@/lib/auth/session-token'
import { rememberToMs } from '@/lib/session'
import { clientIp, escapeHtml, hashIp } from '@/lib/visitor-chat/core'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { DEMO_INFO, isDemoKind, type DemoKind } from '@/lib/demo/kinds'
import { createDemoCompany, createDemoOffice } from '@/lib/demo/server'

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
  const recent = await supabase.from('demo_leads').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', hourAgo)
  if (recent.error) return err(503, 'Демо ще не ввімкнене')
  if ((recent.count ?? 0) >= 5) return err(429, 'Забагато спроб з цієї адреси. Спробуйте через годину.')

  const pattern = email.replace(/[\\%_]/g, m => '\\' + m)
  const { data: existing } = await supabase.from('users').select('id, is_demo').ilike('email', pattern).limit(1)
  if (existing && existing.length) {
    return err(409, 'Акаунт з цією адресою вже існує. Увійдіть, а якщо це демо-акаунт, там можна обрати інше демо.', { code: 'email_taken' })
  }

  const userId = `user-demo-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`
  const now = new Date().toISOString()
  const { error: userError } = await supabase.from('users').insert({
    id: userId,
    email,
    name,
    phone,
    role: 'company_owner',
    password_hash: await bcrypt.hash(password, 12),
    is_demo: true,
    created_at: now,
    updated_at: now,
    last_login_at: now,
  })
  if (userError) {
    console.error('[demo/start] user:', userError.message)
    return err(500, 'Не вдалося створити демо-акаунт')
  }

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
    companyId = kind === 'biuro' ? (await createDemoOffice(userId)).companyId : (await createDemoCompany(userId, kind)).companyId
  } catch (e) {
    console.error('[demo/start] seed:', (e as Error).message)
    await supabase.from('users').delete().eq('id', userId)
    return err(500, 'Не вдалося підготувати демо-дані. Спробуйте ще раз за хвилину.')
  }

  after(() => notifyAdmin({ name, email, phone, companyName, kind }).catch(e => console.error('[demo/start] notify:', (e as Error).message)))

  const maxAge = rememberToMs('30d')
  const token = signSession({ uid: userId, role: 'company_owner', exp: Date.now() + maxAge, demo: true })
  const res = NextResponse.json(
    {
      success: true,
      companyId,
      accountant: kind === 'biuro',
      leadId: lead?.id ?? null,
      user: { id: userId, email, name, role: 'company_owner', phone, has_companies: true, is_demo: true, created_at: now, updated_at: now },
      expiresAt: Date.now() + maxAge,
    },
    { headers: NO_STORE },
  )
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(maxAge / 1000),
  })
  return res
}

/** Powiadomienie superadmina o nowym leadzie z demo (wysyłka wewnętrzna, nie z konta demo). */
async function notifyAdmin(l: { name: string; email: string; phone: string; companyName: string | null; kind: DemoKind }) {
  if (!emailConfigured()) return
  let to = (process.env.DEMO_LEADS_NOTIFY_EMAIL || process.env.VISITOR_LEADS_NOTIFY_EMAIL || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  if (!to.length) {
    const { data } = await createServiceRoleClient().from('users').select('email').eq('role', 'super_admin').limit(3)
    to = (data ?? []).map((r: { email: string }) => r.email).filter(Boolean)
  }
  if (!to.length) return
  const rows = [
    ['Imię i nazwisko', l.name],
    ['E-mail', l.email],
    ['Telefon', l.phone],
    ['Firma', l.companyName ?? '—'],
    ['Wybrane demo', DEMO_INFO[l.kind].title],
  ]
  await sendEmail({
    to,
    subject: `Nowa osoba w demo: ${l.name} (${DEMO_INFO[l.kind].title})`,
    text: rows.map(([k, v]) => `${k}: ${v}`).join('\n'),
    html: `<p>Nowa osoba weszła w demo.</p><table>${rows
      .map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#666">${escapeHtml(k)}</td><td><b>${escapeHtml(v)}</b></td></tr>`)
      .join('')}</table><p>Lista: panel superadmina → Leady z demo.</p>`,
  })
}
