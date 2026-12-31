'use client'

import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'
import { COMPANY } from '@/lib/company/info'
import { PasswordResetForm, parseResetLink } from '@/components/auth/password-reset-form'
import { useAuth, DEMO_MODE, type LoginResult, type RememberOption } from '@/lib/auth'
import { landingPath } from '@/lib/auth/landing'
import { safeNextPath } from '@/lib/auth/safe-next'
import { TFA_T } from '@/lib/auth/two-factor-texts'
import { PASSKEY_T } from '@/lib/auth/passkeys-texts'
import { startAuthentication, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser'
import { readViewMode } from '@/lib/view-mode'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Eye,
  EyeOff,
  LogIn,
  AlertCircle,
  ShieldCheck,
  FileDown,
  FolderCheck,
  MessageCircle,
  ChevronDown,
  KeyRound,
  ArrowLeft,
  Mail,
  Lock,
  CheckCircle2,
  Fingerprint,
} from 'lucide-react'
import { DemoAccountsPanel } from '@/components/auth/demo-accounts-panel'
import { cn } from '@/lib/utils'
import { LanguageSwitcher } from '@/components/language-switcher'
import { MiskaLoadingScreen } from '@/components/brand/miska-loading-screen'
import { miskaImageSrc, useChristmasSeason } from '@/lib/swieta'

/**
 * Napis z logo (MiSK – Moja Interaktywna Super Księgowa), wycięty z pełnego logo.
 * Na jasnym tle (telefon) napis bez białej podkładki, żeby nie było białej plamy; na ciemnym tle (panel marki, tryb ciemny) z podkładką, żeby granatowe „Mi” było czytelne.
 */
function MiskaWordmark({ size = 'lg', className }: { size?: 'lg' | 'sm'; className?: string }) {
  const sizes = size === 'lg' ? '320px' : '208px'
  return (
    <div
      className={cn(
        'relative aspect-[900/361] shrink-0',
        size === 'lg' ? 'w-[clamp(13rem,32vh,20rem)]' : 'w-[clamp(9.5rem,42vw,13rem)]',
        className,
      )}
    >
      {size === 'sm' ? (
        <>
          <Image
            src="/images/misk-napis-bez-tla.webp"
            alt="MiSK – Моя Інтерактивна Супер Бухгалтерка"
            fill
            priority
            sizes={sizes}
            className="object-contain dark:hidden"
          />
          <Image
            src="/images/misk-napis.webp"
            alt=""
            aria-hidden
            fill
            sizes={sizes}
            className="hidden object-contain dark:block"
          />
        </>
      ) : (
        <Image
          src="/images/misk-napis.webp"
          alt="MiSK – Моя Інтерактивна Супер Бухгалтерка"
          fill
          priority
          sizes={sizes}
          className="object-contain drop-shadow-[0_8px_20px_rgba(0,0,0,0.18)]"
        />
      )}
    </div>
  )
}

const REMEMBER_OPTIONS: { value: RememberOption; label: string; hint: string }[] = [
  { value: 'session', label: 'Tylko teraz', hint: 'wylogujemy Cię po zamknięciu przeglądarki' },
  { value: '1d', label: '1 dzień', hint: 'na tym urządzeniu' },
  { value: '30d', label: '30 dni', hint: 'tylko na prywatnym komputerze' },
]

const TRUST = ['ЄДРПОУ, РНОКПП та ІПН', 'ПДВ 20 / 14 / 7 / 0%', 'Szyfrowane połączenie']

const FEATURES = [
  {
    icon: FileDown,
    title: 'Рахунки з пошти та WhatsApp потрапляють до бюро',
    text: 'Програма читає файл або фото і готує запис на перевірку.',
  },
  {
    icon: FolderCheck,
    title: 'Dokumenty i rozliczenia w jednym miejscu',
    text: 'Widzisz, czego brakuje w danym miesiącu i co jest już zaksięgowane.',
  },
  {
    icon: MessageCircle,
    title: 'Kontakt z księgową bez maili',
    text: 'Zdjęcia paragonów, polisy, dokumenty kadrowe, sprawy pracowników i protokoły wysłane na WhatsApp lądują od razu w systemie.',
  },
]

type View = 'login' | 'forgot'

function LoginInner() {
  const xmas = useChristmasSeason()
  const { login, isAuthenticated, currentUser } = useAuth()
  const router = useRouter()
  const params = useSearchParams()

  const [view, setView] = useState<View>('login')
  const [resetNotice, setResetNotice] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState<RememberOption>('session')
  const [showPassword, setShowPassword] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  const [error, setError] = useState('')
  // Weryfikacja dwuetapowa: po poprawnym haśle serwer prosi o kod z aplikacji
  const [needCode, setNeedCode] = useState(false)
  const [totp, setTotp] = useState('')
  // Drugi krok: które sposoby ma konto (kod z aplikacji, klucz dostępu – odcisk palca) i opcje dla urządzenia
  const [methods, setMethods] = useState<{ totp: boolean; passkey: boolean }>({ totp: true, passkey: false })
  const [passkeyOptions, setPasskeyOptions] = useState<PublicKeyCredentialRequestOptionsJSON | null>(null)
  // Logowanie z linku zaproszenia: „Załóż konto” nie może zgubić zaproszenia (inaczej prowadzi do rejestracji firmy z NIP-em)
  const nextRaw = params.get('next')
  const registerHref =
    nextRaw &&
    (nextRaw.startsWith('/join/') ||
      nextRaw.startsWith('/join-klient/') ||
      nextRaw.startsWith('/polecenie/') ||
      nextRaw.startsWith('/protokolant/zaproszenie/') ||
      nextRaw.startsWith('/protokolant/zaproszenie-firmy/'))
      ? nextRaw
      : '/register'
  const [isLoading, setIsLoading] = useState(false)
  const [showTips, setShowTips] = useState(false)

  // Link z e-maila „Ustaw nowe hasło” (/login#nowe-haslo=KOD&e=ADRES): od razu okno nowego hasła z wpisanym kodem
  const [resetCode, setResetCode] = useState<string | null>(null)

  useEffect(() => {
    try {
      const last = window.localStorage.getItem('last_login_email')
      if (last) setEmail(last)
    } catch {
      /* brak dostępu do storage */
    }
    const fromLink = parseResetLink(window.location.hash)
    if (fromLink) {
      setEmail(fromLink.email)
      setResetCode(fromLink.code)
      setView('forgot')
      // Kod znika z paska adresu (i historii), żeby nie został na ekranie ani w zakładkach
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
  }, [])

  useEffect(() => {
    if (isAuthenticated && currentUser) {
      const raw = params.get('next')
      let next = safeNextPath(raw)
      // Panel protokolanta tylko dla protokolantów: inne konto (np. po wylogowaniu protokolanta na tym samym urządzeniu)
      // idzie do swojego programu, a nie na pustą stronę protokołów. Link z zaproszeniem (i prośbą zleceniodawcy „Zostań protokolantem”) działa zawsze.
      if (
        next?.startsWith('/protokolant') &&
        !next.startsWith('/protokolant/zaproszenie/') &&
        !next.startsWith('/protokolant/zaproszenie-firmy/') &&
        !currentUser.protocol_writer
      )
        next = null
      // Panel wg roli (lib/auth/landing.ts): księgowa → Panel księgowej, superadmin → /nimda, klient → Panel klienta
      router.replace(next ?? landingPath(currentUser, readViewMode(currentUser.id)))
    }
  }, [isAuthenticated, currentUser, router, params])

  /** Wynik logowania (hasło, kod albo klucz dostępu). Zwraca opcje urządzenia, gdy można od razu poprosić o odcisk palca. */
  const handleResult = (mail: string, result: LoginResult): PublicKeyCredentialRequestOptionsJSON | null => {
    if (result.success) {
      try {
        window.localStorage.setItem('last_login_email', mail.trim().toLowerCase())
      } catch {
        /* ignore */
      }
      return null
    }
    if (result.code === 'totp_required' || result.code === 'totp_invalid') {
      const m = result.methods ?? { totp: true, passkey: false }
      const opts = (result.passkeyOptions as PublicKeyCredentialRequestOptionsJSON | undefined) ?? null
      setNeedCode(true)
      setTotp('')
      setMethods(m)
      setPasskeyOptions(opts)
      if (result.code === 'totp_invalid') setError(result.error || TFA_T.loginInvalid)
      return result.code === 'totp_required' && m.passkey ? opts : null
    }
    if (result.code === 'weak_password') {
      // Zbyt proste hasło (np. dawne 12345678): od razu formularz nowego hasła z kodem z e-maila
      setResetNotice(result.error || null)
      setView('forgot')
    } else {
      setError(result.error || 'Nie udało się zalogować')
    }
    return null
  }

  /** Odcisk palca / Windows Hello / telefon: urządzenie podpisuje wyzwanie, serwer sprawdza podpis i loguje. */
  const passkeyStep = async (mail: string, pass: string, opts: PublicKeyCredentialRequestOptionsJSON | null) => {
    if (!opts) return
    setError('')
    setIsLoading(true)
    let response
    try {
      response = await startAuthentication({ optionsJSON: opts })
    } catch {
      setError(PASSKEY_T.loginCancelled)
      setIsLoading(false)
      return
    }
    handleResult(mail, await login(mail, pass, remember, undefined, response))
    setIsLoading(false)
  }

  const doLogin = async (mail: string, pass: string) => {
    setError('')
    setIsLoading(true)
    const code = needCode && methods.totp && totp.trim() ? totp : undefined
    const autoPasskey = handleResult(mail, await login(mail, pass, remember, code))
    setIsLoading(false)
    // Konto z kluczem dostępu: od razu okno odcisku palca (można anulować i wpisać kod z aplikacji)
    if (autoPasskey) await passkeyStep(mail, pass, autoPasskey)
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    doLogin(email, password)
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setCapsLock(e.getModifierState?.('CapsLock') ?? false)
  }

  if (isAuthenticated) {
    return <MiskaLoadingScreen />
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] bg-background">
      {/* Panel marki */}
      <aside className="relative hidden lg:flex min-h-screen flex-col items-center justify-center overflow-hidden bg-sidebar px-10 py-[clamp(1rem,4vh,2.5rem)] text-sidebar-foreground xl:px-16">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-32 -top-32 h-[420px] w-[420px] rounded-full bg-sidebar-primary/20 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-40 -left-24 h-[360px] w-[360px] rounded-full bg-sidebar-accent blur-3xl"
        />

        <div className="relative flex w-full max-w-5xl items-center gap-[clamp(1.5rem,3vw,3.5rem)]">
          {/* MiSKA w całej postaci (szerokie ekrany) */}
          <Link
            href="/welcome"
            aria-label="Strona główna MiSKA"
            className="relative hidden aspect-[626/1529] h-[clamp(26rem,80vh,52rem)] shrink-0 xl:block"
          >
            <div
              aria-hidden
              className="absolute inset-x-[-25%] top-[8%] bottom-[20%] rounded-full bg-sidebar-primary/25 blur-3xl"
            />
            <div
              aria-hidden
              className="absolute -bottom-2 left-[10%] right-[10%] h-6 rounded-[50%] bg-black/40 blur-md"
            />
            <Image
              src="/images/miska-postac.webp"
              alt="MiSKA – Моя Інтерактивна Супер Бухгалтерка AI"
              fill
              priority
              sizes="360px"
              className="relative object-contain drop-shadow-[0_18px_40px_rgba(0,0,0,0.35)]"
            />
          </Link>

          <div className="relative flex w-full min-w-0 max-w-2xl flex-col items-center gap-[clamp(0.75rem,2.2vh,2rem)] text-center xl:items-start xl:text-left">
            {/* Popiersie MiSKI (węższe ekrany) */}
            <Link
              href="/welcome"
              aria-label="Strona główna MiSKA"
              className="relative block aspect-[640/760] h-[clamp(10rem,30vh,20rem)] transition-transform hover:scale-[1.02] xl:hidden"
            >
              <div aria-hidden className="absolute inset-[10%] rounded-full bg-sidebar-primary/30 blur-3xl" />
              <Image
                src="/images/miska-popiersie.webp"
                alt="MiSKA – Моя Інтерактивна Супер Бухгалтерка AI"
                fill
                priority
                sizes="320px"
                className="relative object-contain [mask-image:linear-gradient(to_bottom,black_75%,transparent)]"
              />
            </Link>

            <MiskaWordmark />

            <div className="space-y-3">
              <p data-no-i18n className="text-[clamp(1rem,2.4vh,1.5rem)] font-semibold text-sidebar-primary">
                Менше ганятися за клієнтами
              </p>
              <h2 className="text-[clamp(1.5rem,4.2vh,2.85rem)] xl:text-[clamp(1.5rem,3.6vh,2.4rem)] font-semibold leading-[1.1] tracking-tight">
                Księgowość Twojej firmy, <br className="xl:hidden 2xl:block" />
                ułożona w&nbsp;jednym panelu.
              </h2>
              <p className="text-[clamp(0.9rem,2vh,1.25rem)] text-sidebar-foreground/70">
                Dla biura rachunkowego i jego klientów. Każdy widzi to, co do niego należy.
              </p>
            </div>

            <ul className="w-full max-w-xl space-y-[clamp(0.4rem,1.6vh,1.25rem)] text-left">
              {FEATURES.map(f => (
                <li key={f.title} className="flex gap-4">
                  <span className="mt-0.5 flex size-[clamp(2.25rem,4.4vh,2.75rem)] shrink-0 items-center justify-center rounded-xl bg-sidebar-primary/20 text-sidebar-primary ring-1 ring-sidebar-primary/25">
                    <f.icon className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-[clamp(0.9rem,1.9vh,1.125rem)] font-semibold">{f.title}</p>
                    <p className="text-[clamp(0.78rem,1.65vh,1rem)] leading-snug text-sidebar-foreground/70">
                      {f.text}
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            {/* Zaufanie: tylko to, co aplikacja naprawdę robi */}
            <div className="flex flex-wrap items-center justify-center gap-2 xl:justify-start">
              {TRUST.map(t => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[clamp(0.7rem,1.45vh,0.875rem)] font-medium text-sidebar-foreground/85"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-sidebar-primary" />
                  {t}
                </span>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* Formularz */}
      <main className="relative flex items-center justify-center bg-[radial-gradient(ellipse_120%_55%_at_50%_0%,oklch(0.9_0.07_180)_0%,oklch(0.95_0.035_185)_45%,transparent_80%)] px-4 py-[clamp(1rem,4vh,2.5rem)] sm:px-8 lg:bg-none dark:bg-[radial-gradient(ellipse_120%_55%_at_50%_0%,oklch(0.35_0.06_185)_0%,transparent_75%)] dark:lg:bg-none">
        <Link
          href="/welcome"
          className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Strona główna
        </Link>
        <LanguageSwitcher className="absolute right-3 top-3" />
        <div className="w-full max-w-[420px] space-y-6">
          {/* MiSKA na telefonie: popiersie + nazwa */}
          <div className="mt-6 flex items-center justify-center gap-4 lg:hidden">
            <Link
              href="/welcome"
              aria-label="Strona główna MiSKA"
              className="relative block aspect-[640/760] h-36 shrink-0 sm:h-44"
            >
              <div
                aria-hidden
                className="absolute inset-[14%] rounded-full bg-teal-300/40 blur-2xl dark:bg-teal-400/25"
              />
              <Image
                src="/images/miska-popiersie.webp"
                alt="MiSKA – Моя Інтерактивна Супер Бухгалтерка AI"
                fill
                priority
                sizes="(min-width: 640px) 148px, 122px"
                className="relative object-contain [mask-image:linear-gradient(to_bottom,black_72%,transparent)]"
              />
            </Link>
            <MiskaWordmark size="sm" />
          </div>

          {/* Zakładki */}
          <div role="tablist" className="grid grid-cols-2 rounded-lg bg-muted p-1 text-sm">
            <button
              role="tab"
              aria-selected={view !== 'forgot'}
              onClick={() => setView('login')}
              className={cn(
                'rounded-md px-3 py-2 font-medium transition',
                view !== 'forgot' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Logowanie
            </button>
            <Link
              href={registerHref}
              role="tab"
              aria-selected={false}
              className="rounded-md px-3 py-2 text-center font-medium text-muted-foreground transition hover:text-foreground"
            >
              Załóż konto
            </Link>
          </div>

          {view === 'login' ? (
            <>
              <div className="space-y-1">
                <h1 className="text-2xl font-semibold tracking-tight">Witaj ponownie</h1>
                <p className="text-sm text-muted-foreground">Zaloguj się adresem e-mail podanym w biurze.</p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {!error && params.get('registered') === 'true' && params.get('typ') === 'biuro' && (
                  <Alert>
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertDescription>
                      Konto biura gotowe. Zaloguj się – od razu trafisz do panelu biura.
                    </AlertDescription>
                  </Alert>
                )}
                {!error && params.get('expired') === '1' && (
                  <Alert>
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                      Sesja wygasła. Zaloguj się ponownie, a wrócisz na tę samą stronę.
                    </AlertDescription>
                  </Alert>
                )}
                {error && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}

                <div className="space-y-2">
                  <Label htmlFor="email">Adres e-mail</Label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      inputMode="email"
                      placeholder="nazwa@firma.pl"
                      value={email}
                      onChange={e => {
                        setEmail(e.target.value)
                        setNeedCode(false)
                      }}
                      required
                      autoComplete="username"
                      className="h-11 pl-9"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Hasło</Label>
                    <button
                      type="button"
                      onClick={() => {
                        setView('forgot')
                        setError('')
                      }}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Nie pamiętasz hasła?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Twoje hasło"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      onKeyUp={onKey}
                      onKeyDown={onKey}
                      required
                      autoComplete="current-password"
                      className="h-11 pl-9 pr-11"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Ukryj hasło' : 'Pokaż hasło'}
                      className="absolute right-0 top-0 flex h-full w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                      onClick={() => setShowPassword(v => !v)}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {capsLock && <p className="text-xs text-amber-700 dark:text-amber-400">Włączony Caps Lock.</p>}
                </div>

                {needCode && methods.passkey && (
                  <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      <Fingerprint className="h-4 w-4 text-primary" /> {PASSKEY_T.loginTitle}
                    </p>
                    <p className="text-xs text-muted-foreground">{PASSKEY_T.loginHint}</p>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11 w-full"
                      disabled={isLoading}
                      onClick={() => {
                        if (passkeyOptions) passkeyStep(email, password, passkeyOptions)
                        else doLogin(email, password)
                      }}
                    >
                      <Fingerprint className="mr-2 h-5 w-5" /> {PASSKEY_T.loginUse}
                    </Button>
                  </div>
                )}

                {needCode && methods.totp && (
                  <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
                    {methods.passkey && (
                      <p className="text-center text-xs text-muted-foreground">{PASSKEY_T.loginOrCode}</p>
                    )}
                    <Label htmlFor="totp" className="flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-primary" /> {TFA_T.codeLabel}
                    </Label>
                    <p className="text-xs text-muted-foreground">{TFA_T.loginRequired}</p>
                    <Input
                      id="totp"
                      inputMode="text"
                      autoComplete="one-time-code"
                      autoFocus={!methods.passkey}
                      placeholder={TFA_T.codePlaceholder}
                      value={totp}
                      onChange={e => setTotp(e.target.value)}
                      className="h-11 text-center font-mono text-lg tracking-widest"
                    />
                    <p className="text-xs text-muted-foreground">{TFA_T.codeHint}</p>
                  </div>
                )}

                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">Zapamiętaj mnie</legend>
                  <div className="grid grid-cols-3 gap-2">
                    {REMEMBER_OPTIONS.map(o => (
                      <label
                        key={o.value}
                        className={cn(
                          'cursor-pointer rounded-md border px-2 py-2 text-center text-sm transition',
                          remember === o.value
                            ? 'border-primary bg-primary/5 font-medium text-foreground'
                            : 'text-muted-foreground hover:border-foreground/30',
                        )}
                      >
                        <input
                          type="radio"
                          name="remember"
                          value={o.value}
                          checked={remember === o.value}
                          onChange={() => setRemember(o.value)}
                          className="sr-only"
                        />
                        {o.label}
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {REMEMBER_OPTIONS.find(o => o.value === remember)?.hint}
                  </p>
                </fieldset>

                <Button
                  type="submit"
                  className="h-12 w-full rounded-xl border-0 bg-[linear-gradient(135deg,oklch(0.62_0.13_180),oklch(0.48_0.15_250))] text-base font-semibold text-white shadow-lg shadow-cyan-600/25 transition hover:brightness-110 hover:shadow-cyan-600/40 disabled:opacity-90"
                  disabled={
                    isLoading || !email || !password || (needCode && methods.totp && !methods.passkey && !totp.trim())
                  }
                >
                  {isLoading ? (
                    <span className="flex items-center gap-2">
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      Logowanie…
                    </span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <LogIn className="h-4 w-4" />
                      Zaloguj się
                    </span>
                  )}
                </Button>
              </form>

              <p className="text-center text-sm text-muted-foreground">
                Nie masz konta?{' '}
                <Link href={registerHref} className="font-medium text-primary hover:underline">
                  Zarejestruj firmę
                </Link>{' '}
                albo poproś biuro o kod zaproszenia.
              </p>
              <p className="text-center text-sm text-muted-foreground">
                Jesteś księgową lub prowadzisz biuro rachunkowe?{' '}
                <Link href="/register?typ=biuro" className="font-medium text-primary hover:underline">
                  Załóż konto biura
                </Link>
              </p>
              <p className="text-center text-sm text-muted-foreground">
                Chcesz najpierw zobaczyć program?{' '}
                <Link href="/demo" className="font-medium text-primary hover:underline">
                  Wypróbuj demo
                </Link>
              </p>
              <p className="text-center text-xs text-muted-foreground">
                <Link href="/o-nas" className="hover:underline">
                  O nas
                </Link>
                {' · '}
                <Link href="/regulamin" className="hover:underline">
                  Regulamin
                </Link>
                {' · '}
                <Link href="/polityka-prywatnosci" className="hover:underline">
                  Polityka prywatności i RODO
                </Link>
              </p>
            </>
          ) : (
            <div className="space-y-5">
              <button
                type="button"
                onClick={() => setView('login')}
                className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" /> Wróć do logowania
              </button>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <KeyRound className="h-5 w-5" />
              </div>
              <div className="space-y-2">
                <h1 className="text-2xl font-semibold tracking-tight">Nie pamiętasz hasła?</h1>
              </div>
              <PasswordResetForm
                key={resetCode ?? 'form'}
                initialEmail={email}
                initialCode={resetCode}
                notice={resetNotice}
                onDone={mail => {
                  setEmail(mail)
                  setPassword('')
                  setResetNotice(null)
                  setResetCode(null)
                  setView('login')
                }}
              />
            </div>
          )}

          {/* Zasady bezpieczeństwa */}
          <div className="rounded-lg border bg-card">
            <button
              type="button"
              onClick={() => setShowTips(v => !v)}
              className="flex w-full items-center justify-between rounded-lg px-4 py-3 text-sm font-medium transition-colors hover:bg-hover"
              aria-expanded={showTips}
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-secondary" />
                Jak bezpiecznie się logować
              </span>
              <ChevronDown className={cn('h-4 w-4 transition', showTips && 'rotate-180')} />
            </button>
            {showTips && (
              <ul className="space-y-2 border-t px-4 py-3 text-sm text-muted-foreground">
                <li>Sprawdź, czy adres w przeglądarce to adres Twojego biura i zaczyna się od https.</li>
                <li>Nie podawaj hasła w odpowiedzi na e-mail ani SMS. Biuro nigdy o nie nie prosi.</li>
                <li>Na wspólnym komputerze wybierz „Tylko teraz” i wyloguj się po pracy.</li>
              </ul>
            )}
          </div>

          {DEMO_MODE && <DemoAccountsPanel disabled={isLoading} onPick={mail => doLogin(mail, '12345678')} />}
        </div>
      </main>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  )
}
