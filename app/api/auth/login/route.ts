import { allFlagsOff } from '@/lib/feature-flags/core'
import { featuresFor } from '@/lib/feature-flags/server'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { DEMO_OWNER_COOKIE, DEMO_RETURN_COOKIE } from '@/lib/auth/session-token'
import bcrypt from 'bcryptjs'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { accountantCompanyIds, hasClientCompanies } from '@/lib/auth/company-access'
import { isProtocolWriter } from '@/lib/invoicing/site-protocols-server'
import { isInvestor } from '@/lib/investor/access'
import { PREVIEW_COOKIE } from '@/lib/auth/preview-as'
import { recordLogin } from '@/lib/auth/login-history'
import { isWeakPassword } from '@/lib/auth/weak-password'
import { AUTH_T } from '@/lib/auth/auth-texts'
import { SUPERADMIN_FALLBACK_ROLE, superAdminLockedWithout2fa } from '@/lib/auth/superadmin-2fa'
import { checkSecondFactor, twoFactorEnabled, type SecondFactorResult, type TwoFactorUser } from '@/lib/auth/two-factor'
import { TFA_T } from '@/lib/auth/two-factor-texts'
import {
  authenticationOptions,
  passkeyEnabled,
  relyingParty,
  verifyPasskeyLogin,
  type PasskeyUser,
} from '@/lib/auth/passkeys'
import { PASSKEY_T } from '@/lib/auth/passkeys-texts'
import type { AuthenticationResponseJSON } from '@simplewebauthn/server'
import {
  clearLoginFailures,
  loginClientIp,
  recordLoginFailure,
  releaseLoginAttempt,
  reserveLoginAttempt,
} from '@/lib/auth/login-throttle'
import { maybeAlertFailedLogin } from '@/lib/auth/login-alert'
import { SESSION_COOKIE, signSession, rememberToMs, isDemoMode, type RememberOption } from '@/lib/session'
import { isServiceOperator } from '@/lib/service-panel/access'

/**
 * POST /api/auth/login
 * Body: { email, password, remember: 'session' | '1d' | '30d', code?, passkey? }
 * Konto z weryfikacją dwuetapową (2FA) albo kluczem dostępu: bez drugiego kroku → 401 code 'totp_required'
 * (z methods: { totp, passkey } i passkey_options dla przeglądarki), zły kod / podpis → 'totp_invalid' (liczy się jak zła próba).
 * Klucze są, ale żaden nie działa na tym adresie strony (i brak 2FA) → 'passkey_unavailable'.
 *
 * Sprawdza hasło po stronie serwera (bcrypt) i ustawia podpisane ciasteczko sesji.
 * Hash hasła nigdy nie trafia do przeglądarki.
 * Hasło demo 12345678 działa tylko, gdy NEXT_PUBLIC_DEMO_MODE=true.
 */

const DEMO_PASSWORD = '12345678'

// Proste ograniczenie prób (na instancję). Na Vercel to tylko pierwsza linia obrony.
// Hash losowego hasła (koszt 12) do wyrównania czasu odpowiedzi dla nieistniejących kont
const DUMMY_HASH = '$2b$12$I1Q6fFhxb2wJaXKu06dAUuo2HzN8Bg6ufPqTmJYIjx2a6Kj5mCqOe'

const attempts = new Map<string, { count: number; until: number }>()
const MAX_ATTEMPTS = 8
const WINDOW_MS = 10 * 60 * 1000

function tooManyAttempts(key: string): boolean {
  const a = attempts.get(key)
  return !!a && a.until > Date.now() && a.count >= MAX_ATTEMPTS
}

function registerFailure(key: string) {
  const now = Date.now()
  const a = attempts.get(key)
  if (!a || a.until < now) attempts.set(key, { count: 1, until: now + WINDOW_MS })
  else a.count++
}

export async function POST(request: NextRequest) {
  let body: {
    email?: string
    password?: string
    remember?: RememberOption
    code?: string
    passkey?: AuthenticationResponseJSON
  }
  try {
    body = await request.json()
  } catch {
    return apiError(400, 'invalid_request')
  }

  const email = (body.email ?? '').trim().toLowerCase()
  const password = body.password ?? ''
  const remember: RememberOption = ['session', '1d', '30d'].includes(body.remember as string)
    ? (body.remember as RememberOption)
    : 'session'

  if (!email || !password) {
    return NextResponse.json({ error: 'Podaj adres e-mail i hasło' }, { status: 400 })
  }

  const ip = loginClientIp(request.headers)
  const key = `${ip}:${email}`
  // Limit w pamięci instancji + wspólny limit w bazie (lib/auth/login-throttle.ts): na konto i na adres IP
  // Próba jest zapisana PRZED sprawdzeniem hasła i liczona razem z nią – równoległe próby nie omijają limitu
  //. Wpis zostaje jako nieudana próba; zwalniany, gdy próba nie była nieudanym logowaniem.
  if (tooManyAttempts(key)) {
    return NextResponse.json({ error: 'Zbyt wiele nieudanych prób. Spróbuj ponownie za kilka minut.' }, { status: 429 })
  }
  const attempt = await reserveLoginAttempt(email, ip)
  if (attempt.blocked) {
    // Obcy, który z wielu adresów wpisuje złe hasła, nie zamyka właścicielowi konta: reset kodem z e-maila zeruje licznik
    return NextResponse.json({ error: AUTH_T.loginBlocked }, { status: 429 })
  }
  /** Nieudana próba: wpis rezerwacji już jest; bez bazy przy rezerwacji – zapis jak dawniej. */
  const failed = async () => {
    if (attempt.id == null) await recordLoginFailure(email, ip)
  }

  const supabase = createServiceRoleClient()
  // select('*'): tabela users w produkcji nie ma wszystkich kolumn z typów
  // (np. avatar), a brakująca kolumna w select() kończy zapytanie błędem.
  // ilike: e-mail w bazie może mieć wielkie litery.
  const pattern = email.replace(/[\\%_*]/g, m => '\\' + m)
  const { data: rows, error: dbError } = await supabase.from('users').select('*').ilike('email', pattern).limit(1)
  if (dbError) {
    console.error('[auth/login] users query failed:', dbError.message)
    await releaseLoginAttempt(attempt.id)
    return NextResponse.json({ error: 'Błąd serwera podczas logowania. Spróbuj za chwilę.' }, { status: 500 })
  }
  const found = rows?.[0] as
    | { id: string; email: string; name: string; role: string; password_hash?: string | null; [k: string]: unknown }
    | undefined
  // Tylko dokładnie ten adres (bez wielkości liter): wzorzec ilike nie może trafić w inne konto
  // (wtedy limit prób liczyłby się dla wpisanego tekstu, a hasło sprawdzałoby się dla innego konta)
  const dbUser = found && String(found.email).trim().toLowerCase() === email.trim().toLowerCase() ? found : undefined

  if (!dbUser) {
    // Tyle samo pracy co przy złym haśle, żeby czas odpowiedzi nie zdradzał, czy konto istnieje
    await bcrypt.compare(password, DUMMY_HASH).catch(() => false)
    registerFailure(key)
    await failed()
    // Ten sam komunikat dla złego e-maila i hasła (nie zdradzamy, czy konto istnieje)
    return NextResponse.json({ error: 'Nieprawidłowy e-mail lub hasło', code: 'invalid' }, { status: 401 })
  }

  let valid = false
  if (dbUser.password_hash) {
    try {
      valid = await bcrypt.compare(password, dbUser.password_hash)
    } catch {
      valid = false
    }
  } else {
    // Konto bez hasła: ten sam czas odpowiedzi co przy złym haśle
    await bcrypt.compare(password, DUMMY_HASH).catch(() => false)
  }
  // Hasła zapisane dawniej słabszym kosztem bcrypt (10) przeliczamy na 12 przy udanym logowaniu:
  // jednakowy czas odpowiedzi dla wszystkich kont (nie da się po nim rozpoznać konta) i mocniejszy skrót.
  if (valid && dbUser.password_hash && bcrypt.getRounds(dbUser.password_hash) < 12) {
    const rehashed = await bcrypt.hash(password, 12)
    await supabase
      .from('users')
      .update({ password_hash: rehashed })
      .eq('id', dbUser.id)
      .then(
        () => undefined,
        () => undefined,
      )
  }
  // Hasło demo tylko dla kont demo (nigdy dla prawdziwych kont, nawet przy włączonym trybie demo)
  if (!valid && isDemoMode() && dbUser.is_demo === true && password === DEMO_PASSWORD) valid = true

  if (!valid) {
    registerFailure(key)
    await failed()
    // Alert dla właściciela konta: e-mail + push po 3. i 10. złym haśle (lib/auth/login-alert.ts)
    await maybeAlertFailedLogin({ user: dbUser, kind: 'password', ip, userAgent: request.headers.get('user-agent') })
    return NextResponse.json({ error: 'Nieprawidłowy e-mail lub hasło', code: 'invalid' }, { status: 401 })
  }

  // Drugi krok logowania (lib/auth/two-factor.ts, lib/auth/passkeys.ts): kod z aplikacji / kod zapasowy
  // albo klucz dostępu (odcisk palca, Windows Hello, telefon). Wystarczy jeden z nich.
  const tf = dbUser as unknown as TwoFactorUser & PasskeyUser
  const hasTotp = twoFactorEnabled(tf)
  const hasKey = passkeyEnabled(tf)
  const rp = relyingParty(request.headers)
  const codeIn = typeof body.code === 'string' ? body.code.trim() : ''
  const passkeyIn = body.passkey && typeof body.passkey === 'object' ? body.passkey : null
  let second: SecondFactorResult = 'ok'
  if (hasTotp || hasKey) {
    if (passkeyIn) second = hasKey && rp && (await verifyPasskeyLogin(tf, passkeyIn, rp)) ? 'ok' : 'invalid'
    else if (codeIn) second = hasTotp ? await checkSecondFactor(tf, codeIn) : 'invalid'
    else second = 'required'
  }
  if (second === 'limited') {
    // Limit kodów na konto (audyt P4-01): nie mówimy, czy ten kod był dobry
    await releaseLoginAttempt(attempt.id)
    return NextResponse.json({ error: TFA_T.tooManyCodes }, { status: 429 })
  }
  if (second !== 'ok') {
    if (second === 'invalid') {
      registerFailure(key)
      await failed()
      // Hasło było poprawne: ktoś je zna – alert od razu
      await maybeAlertFailedLogin({ user: dbUser, kind: 'totp', ip, userAgent: request.headers.get('user-agent') })
    }
    if (second === 'required') await releaseLoginAttempt(attempt.id)
    // Nowe jednorazowe wyzwanie dla urządzenia (tylko klucze tej domeny); także po nieudanej próbie – można od razu ponowić
    const passkeyOptions = hasKey && rp ? await authenticationOptions(tf, rp).catch(() => null) : null
    if (hasKey && !hasTotp && !passkeyOptions) {
      // Klucze są, ale żaden nie pasuje do tego adresu strony (albo baza nie odpowiedziała)
      return NextResponse.json({ error: PASSKEY_T.wrongDomain, code: 'passkey_unavailable' }, { status: 401 })
    }
    const viaKey = !!passkeyOptions
    return NextResponse.json(
      {
        error:
          second === 'required'
            ? viaKey
              ? PASSKEY_T.loginRequired
              : TFA_T.loginRequired
            : passkeyIn
              ? PASSKEY_T.loginInvalid
              : TFA_T.loginInvalid,
        code: second === 'required' ? 'totp_required' : 'totp_invalid',
        methods: { totp: hasTotp, passkey: viaKey },
        ...(passkeyOptions ? { passkey_options: passkeyOptions } : {}),
      },
      { status: 401 },
    )
  }

  // Zbyt proste hasło (np. dawne domyślne 12345678) nie otwiera prawdziwego konta: każdy mógłby je zgadnąć.
  // Osoba ustawia nowe hasło kodem z e-maila („Nie pamiętasz hasła?”). Sprawdzane dopiero po drugim kroku,
  // żeby odpowiedź nie potwierdzała hasła osobie bez kodu 2FA (przegląd 15.12, D-L4).
  if (dbUser.is_demo !== true && isWeakPassword(password)) {
    await releaseLoginAttempt(attempt.id)
    return NextResponse.json({ error: AUTH_T.weakLogin, code: 'weak_password' }, { status: 403 })
  }

  // Konto bez firmy też może się zalogować: trafi na stronę „Dołącz do firmy”,
  // gdzie przyjmie zaproszenie albo poprosi właściciela o dostęp.
  const { data: access } = await supabase
    .from('company_users')
    .select('id, companies!inner(deleted_at)')
    .eq('user_id', dbUser.id)
    .is('companies.deleted_at', null)
    .limit(1)
  const hasCompanies = !!access && access.length > 0

  attempts.delete(key)
  await clearLoginFailures(email)

  const maxAge = rememberToMs(remember)
  const isDemo = dbUser.is_demo === true
  // Historia logowań (Firma → Dostępy firmy): id wpisu w tokenie, żeby liczyć czas sesji
  const sid = await recordLogin(dbUser.id, request.headers.get('user-agent'))
  const token = signSession({
    uid: dbUser.id,
    role: dbUser.role,
    exp: Date.now() + maxAge,
    ...(isDemo ? { demo: true } : {}),
    ...(sid ? { sid } : {}),
  })

  const accountantIds = await accountantCompanyIds(dbUser.id)
  // Ta sama rola co w /api/auth/session: superadmin bez drugiego kroku działa jak zwykłe konto. Inaczej tuż po
  // zalogowaniu panel otwierał się z zerami i błędem zamiast prośby o włączenie weryfikacji dwuetapowej.
  const needs2fa = superAdminLockedWithout2fa(dbUser.role, tf)
  const role = needs2fa ? SUPERADMIN_FALLBACK_ROLE : dbUser.role
  const user = {
    id: dbUser.id,
    email: dbUser.email,
    name: dbUser.name,
    role,
    ...(needs2fa ? { superAdminNeeds2fa: true } : {}),
    phone: dbUser.phone ?? null,
    avatar: dbUser.avatar ?? dbUser.avatar_url ?? null,
    created_at: dbUser.created_at,
    updated_at: dbUser.updated_at,
    has_companies: hasCompanies,
    is_demo: isDemo,
    // Układ programu znany od pierwszego ekranu po zalogowaniu (bez mignięcia drugiego układu)
    features: await featuresFor({ id: dbUser.id, email: dbUser.email, role, is_demo: isDemo }).catch(() =>
      allFlagsOff(),
    ),
    company_accountant: accountantIds.length > 0,
    accountant_company_ids: accountantIds,
    // Tylko księgowa (bez własnej firmy jako klient): po zalogowaniu Panel księgowej, nie Panel klienta
    client_companies: await hasClientCompanies(dbUser.id),
    protocol_writer: await isProtocolWriter(dbUser.id, dbUser.email).catch(() => false),
    investor: await isInvestor(dbUser.id, dbUser.email).catch(() => false),
    service_operator: role === 'super_admin' ? false : await isServiceOperator(String(dbUser.id)).catch(() => false),
  }
  const res = NextResponse.json({ success: true, user, expiresAt: Date.now() + maxAge })
  // Nowe logowanie kończy ewentualny powrót z demo poprzedniej osoby
  res.cookies.set(DEMO_RETURN_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  res.cookies.set(DEMO_OWNER_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    // 'session' = ciasteczko sesyjne (znika po zamknięciu przeglądarki)
    ...(remember === 'session' ? {} : { maxAge: Math.floor(maxAge / 1000) }),
  })

  // Nowe logowanie nie dziedziczy podglądu superadmina „jako użytkownik” z poprzedniej sesji
  res.cookies.set(PREVIEW_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })

  // Zapis daty ostatniego logowania (kolumna opcjonalna, błąd ignorujemy)
  await supabase
    .from('users')
    .update({ last_login_at: new Date().toISOString() })
    .eq('id', dbUser.id)
    .then(
      () => undefined,
      () => undefined,
    )

  return res
}
