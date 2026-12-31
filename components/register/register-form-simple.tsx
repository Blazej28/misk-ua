'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { ArrowLeft, Building2, CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { EmailCodeDialog } from '@/components/auth/email-code-dialog'
import { useAuth } from '@/lib/auth'
import { COMPANY } from '@/lib/company/info'
import { REF_TEXTS } from '@/lib/referral-program/texts'
import { TAX_ID_T, isValidUaCompanyCode } from '@/lib/country/ua/ids'
import type { TaxFormValue } from '@/components/company/tax-form-fields'
import { SIGNUP_SOURCES, SIGNUP_SOURCE_TEXTS } from '@/lib/signup-source/core'

type AccountType = 'client' | 'company' | 'office'

const EMPTY_TAX: TaxFormValue = {
  legal_form: null,
  tax_form: 'not_set',
  ryczalt_rate: null,
  accounting_records: null,
  pkd_main: null,
  ip_box: false,
}

/**
 * Krótki formularz rejestracji (od 19.12.2026, domyślny – lib/register/variant.ts): jeden ekran na telefonie,
 * imię i nazwisko, e-mail, hasło (bez powtarzania, z „Pokaż”) i kod firmy (ЄДРПОУ / РНОКПП) z nazwą; reszta (adres, opodatkowanie, telefon) w onboardingu po zalogowaniu. Serwer i kod z e-maila –
 * te same co w pełnym formularzu (/api/auth/register).
 *
 * embedded = sam formularz do wstawienia na stronę dla reklam (/start): bez pełnoekranowego tła, linku
 * „Strona główna”, logo, paska promocji i pytania „Skąd się o nas dowiedziałeś?” (źródło zna już raport ruchu).
 */
export function RegisterFormSimple({ embedded = false }: { embedded?: boolean } = {}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { clearSession, login } = useAuth()
  const programCode = searchParams.get('pol')
  const waToken = searchParams.get('wa')
  const typ = searchParams.get('typ')

  const [accountType, setAccountType] = useState<AccountType>(
    // Od 19.12.2026 rejestrują się tylko firmy i biura rachunkowe (bez „Zakładam firmę”; ?typ=nowa-firma = firma)
    typ === 'biuro' ? 'office' : programCode && searchParams.get('klient') !== '0' ? 'client' : 'company',
  )
  const [referrer, setReferrer] = useState<{ name: string; officeName: string | null; isOffice: boolean } | null>(null)
  const officeReferral = !!referrer?.isOffice
  const referrerOffice = referrer?.officeName && referrer.officeName !== referrer.name ? referrer.officeName : null
  const asClient = officeReferral && accountType === 'client'
  const isOffice = accountType === 'office'

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [nip, setNip] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [registry, setRegistry] = useState<{
    nip: string
    regon: string
    krs: string
    address: string
    city: string
    postalCode: string
  } | null>(null)
  const [taxForm, setTaxForm] = useState<TaxFormValue>(EMPTY_TAX)
  const [lookup, setLookup] = useState<'idle' | 'busy' | 'found' | 'notfound'>('idle')
  const [editName, setEditName] = useState(false)
  const [nipTaken, setNipTaken] = useState<{ nip: string; notified: boolean } | null>(null)
  // NIP z formularza jest już w MiSK: sama informacja, prośba do właściciela idzie po potwierdzeniu e-maila
  const [nipKnown, setNipKnown] = useState<string | null>(null)
  const [signupSource, setSignupSource] = useState('')
  const [waPhone, setWaPhone] = useState<string | null>(null)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [emailTaken, setEmailTaken] = useState(false)
  const [joinRequestNip, setJoinRequestNip] = useState<string | null>(null)
  const [codeStep, setCodeStep] = useState<{ email: string; error: string | null } | null>(null)
  const emailCodeRef = useRef('')
  const lookedUp = useRef<string | null>(null)

  // Kto poleca (link /p/KOD → /polecenie/KOD → tutaj z ?pol=KOD)
  useEffect(() => {
    if (!programCode) return
    fetch(`/api/polecenie/${encodeURIComponent(programCode)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (j?.valid) setReferrer({ name: j.name, officeName: j.officeName ?? null, isOffice: !!j.isOffice })
        if (!j?.valid || !j.isOffice) setAccountType(t => (t === 'client' ? 'company' : t))
      })
      .catch(() => setAccountType(t => (t === 'client' ? 'company' : t)))
  }, [programCode])

  // Numer WhatsApp z linku MiSKi: idzie do konta bez osobnego pola
  useEffect(() => {
    if (!waToken) return
    fetch(`/api/auth/wa-register?t=${encodeURIComponent(waToken)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(j => {
        if (j.success) setWaPhone(j.phone)
      })
      .catch(() => undefined)
  }, [waToken])

  const cleanNip = nip.replace(/\D/g, '')

  const clearCompany = () => {
    setCompanyName('')
    setRegistry(null)
    setTaxForm(EMPTY_TAX)
    setLookup('idle')
    setEditName(false)
    lookedUp.current = null
  }

  // Pełny kod (ЄДРПОУ / РНОКПП): sprawdzamy, czy firma jest już w MiSK. Danych z rejestru UA jeszcze nie pobieramy,
  // więc pokazujemy pole nazwy.
  useEffect(() => {
    if (!isValidUaCompanyCode(cleanNip) || lookedUp.current === cleanNip) return
    const n = cleanNip
    lookedUp.current = n
    setLookup('notfound')
    setNipTaken(null)
    setNipKnown(null)
    fetch('/api/auth/check-nip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nip: n }),
    })
      .then(r => r.json())
      .then(taken => {
        if (lookedUp.current === n && taken?.exists) setNipKnown(n)
      })
      .catch(() => undefined)
  }, [cleanNip])

  const submit = async () => {
    setError(null)
    setEmailTaken(false)
    if (password.length < 8) {
      setError('Hasło musi mieć co najmniej 8 znaków')
      return
    }
    if (isOffice && (!cleanNip || !companyName.trim())) {
      setError('Введіть код ЄДРПОУ або РНОКПП і назву бухгалтерської компанії')
      return
    }
    if (cleanNip && !isValidUaCompanyCode(cleanNip)) {
      setError(TAX_ID_T.invalid)
      return
    }
    setBusy(true)
    try {
      const withCompany = !!cleanNip
      const reg = withCompany && registry?.nip === cleanNip ? registry : null
      const payload = {
        name: name.trim(),
        email: email.trim(),
        phone: waPhone ?? '',
        password,
        confirmPassword: password,
        role: 'owner',
        companyName: withCompany ? companyName.trim() : '',
        nip: withCompany ? cleanNip : '',
        regon: reg?.regon ?? '',
        krs: reg?.krs ?? '',
        address: reg?.address ?? '',
        city: reg?.city ?? '',
        postalCode: reg?.postalCode ?? '',
        programCode: programCode ?? undefined,
        attachToReferrer: asClient || undefined,
        waToken: waPhone && waToken ? waToken : undefined,
        legalForm: withCompany ? taxForm.legal_form : null,
        taxForm: withCompany ? taxForm.tax_form : 'not_set',
        ryczaltRate: withCompany ? taxForm.ryczalt_rate : null,
        accountingRecords: withCompany ? taxForm.accounting_records : null,
        pkdMain: withCompany ? taxForm.pkd_main : null,
        ipBox: withCompany ? taxForm.ip_box : false,
        emailCode: emailCodeRef.current || undefined,
        signupSource: signupSource || undefined,
        accountType: isOffice ? 'office' : 'company',
      }
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (response.status === 202 || (!response.ok && response.status !== 409)) {
        const j = await response
          .clone()
          .json()
          .catch(() => ({}))
        if (j?.needsEmailCode) {
          setCodeStep({ email: payload.email, error: response.status === 202 ? null : j.error || null })
          if (response.status === 202) emailCodeRef.current = ''
          return
        }
      }
      setCodeStep(null)
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setError(data.error || 'Nie udało się utworzyć konta')
        setEmailTaken(data.code === 'email_taken')
        return
      }
      const ok = await response.json().catch(() => ({}))
      if (ok?.nipExists) {
        setNipTaken({ nip: ok.nip || cleanNip, notified: !!ok.notified })
        setNip('')
        clearCompany()
        return
      }
      clearSession()
      if (ok?.joinRequestSent) {
        setJoinRequestNip(ok.joinRequestNip || cleanNip)
        return
      }
      toast.success(isOffice ? 'Konto biura zostało utworzone!' : 'Konto zostało utworzone!')
      // Od razu logujemy tym samym hasłem (adres potwierdzony kodem z e-maila)
      const auto = await login(payload.email, password, 'session').catch(() => ({ success: false }))
      if (auto.success) {
        try {
          window.localStorage.setItem('last_login_email', payload.email.toLowerCase())
        } catch {
          /* brak dostępu do storage */
        }
      }
      router.push(isOffice ? '/login?registered=true&typ=biuro' : '/login?registered=true')
    } catch {
      setError('Wystąpił błąd podczas rejestracji. Spróbuj jeszcze raz.')
    } finally {
      setBusy(false)
    }
  }

  if (joinRequestNip) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md space-y-4 rounded-xl border bg-card p-5">
          <h1 className="text-xl font-semibold">Konto utworzone</h1>
          <p className="text-sm text-muted-foreground">
            Компанія з кодом {joinRequestNip} уже є в MiSK. Її адміністратор отримав запит на приєднання вашого
            облікового запису. Коли він його підтвердить або відхилить, ви отримаєте e-mail.
          </p>
          <Button className="h-11 w-full" onClick={() => router.push('/login?next=/join')}>
            Przejdź do logowania
          </Button>
        </div>
      </div>
    )
  }

  const typeOptions: { value: AccountType; label: string }[] = officeReferral
    ? [
        { value: 'client', label: `Chcę być klientem ${referrerOffice ?? 'tego biura'}` },
        { value: 'company', label: 'Mam już swoją księgową' },
      ]
    : [
        { value: 'company', label: 'Firma' },
        { value: 'office', label: 'Biuro / Księgowa' },
      ]

  return (
    <div
      className={
        embedded ? 'w-full' : 'flex min-h-screen justify-center bg-background px-4 pb-24 pt-3 sm:items-center sm:py-8'
      }
    >
      <div className={embedded ? 'w-full' : 'w-full max-w-md'}>
        {!embedded && (
          <a
            href={COMPANY.homeUrl}
            className="mb-2 inline-flex items-center gap-1.5 rounded-md py-1.5 pr-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Strona główna
          </a>
        )}
        <div className="rounded-xl border bg-card p-4 shadow-sm sm:p-6">
          {embedded ? (
            <h2 className="mb-3 text-xl font-semibold leading-tight">
              {isOffice ? 'Załóż konto biura' : 'Załóż darmowe konto'}
            </h2>
          ) : (
            <div className="mb-3 flex items-center gap-3">
              <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg">
                <Image src="/images/logo.webp" alt="MiSK" fill className="object-cover" />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl font-semibold leading-tight">
                  {isOffice ? 'Załóż konto biura' : 'Załóż konto w MiSK'}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {isOffice ? 'Mniej gonienia klientów, więcej czasu.' : 'Mniej gonienia klientów. Zajmie to minutę.'}
                </p>
              </div>
            </div>
          )}

          {programCode && (
            <p className="mb-4 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm">
              {asClient && referrer
                ? `${referrer.name} zostanie Twoją główną księgową i zobaczy dokumenty Twojej firmy.`
                : referrer
                  ? `Z polecenia: ${referrer.name}${referrerOffice ? ` (${referrerOffice})` : ''}.`
                  : REF_TEXTS.registerBannerSimple}
            </p>
          )}

          <div role="radiogroup" aria-label="Rodzaj konta" className="mb-3 flex gap-1 rounded-lg bg-muted p-1">
            {typeOptions.map(o => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={accountType === o.value}
                onClick={() => {
                  setAccountType(o.value)
                  setError(null)
                }}
                className={
                  'min-h-10 flex-1 rounded-md px-1.5 py-1.5 text-center text-sm leading-tight transition ' +
                  (accountType === o.value
                    ? 'bg-background font-medium text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground')
                }
              >
                {o.label}
              </button>
            ))}
          </div>
          {error && (
            <Alert variant="destructive" className="mb-4">
              <AlertDescription>
                {error}
                {emailTaken && (
                  <span className="mt-1 block">
                    <Link href="/login" className="font-semibold underline underline-offset-2">
                      Przejdź do logowania
                    </Link>
                  </span>
                )}
              </AlertDescription>
            </Alert>
          )}

          <EmailCodeDialog
            open={!!codeStep}
            email={codeStep?.email ?? ''}
            error={codeStep?.error ?? null}
            busy={busy}
            onSubmit={code => {
              emailCodeRef.current = code
              void submit()
            }}
            onResend={() => {
              emailCodeRef.current = ''
              void submit()
            }}
            onClose={() => {
              emailCodeRef.current = ''
              setCodeStep(null)
            }}
          />

          <form
            onSubmit={e => {
              e.preventDefault()
              void submit()
            }}
            className="space-y-3"
          >
            <div className="grid gap-1.5">
              <Label htmlFor="name">Imię i nazwisko</Label>
              <Input
                id="name"
                name="name"
                autoComplete="name"
                autoCapitalize="words"
                enterKeyHint="next"
                className="h-11"
                value={name}
                onChange={e => setName(e.target.value)}
                required
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="next"
                className="h-11"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="password">Hasło</Label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  enterKeyHint="next"
                  placeholder="co najmniej 8 znaków"
                  className="h-11 pr-12"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  minLength={8}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  aria-label={showPassword ? 'Ukryj hasło' : 'Pokaż hasło'}
                  className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="nip">
                {isOffice ? 'Код бухгалтерської компанії' : 'Код компанії'}{' '}
                {!isOffice && <span className="font-normal text-muted-foreground">(opcjonalnie)</span>}
              </Label>
              <div className="relative">
                <Input
                  id="nip"
                  name="nip"
                  inputMode="numeric"
                  autoComplete="off"
                  enterKeyHint="go"
                  placeholder="ЄДРПОУ (8 цифр) або РНОКПП (10 цифр)"
                  className="h-11 pr-10"
                  value={nip}
                  onChange={e => {
                    setNip(e.target.value)
                    setNipTaken(null)
                    if (e.target.value.replace(/\D/g, '') !== lookedUp.current) clearCompany()
                  }}
                  required={isOffice}
                />
                {lookup === 'busy' && (
                  <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
                )}
              </div>
              {lookup === 'found' && !editName && (
                <p className="flex items-start gap-1.5 text-sm text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    {companyName}{' '}
                    <button
                      type="button"
                      onClick={() => setEditName(true)}
                      className="text-muted-foreground underline underline-offset-2"
                    >
                      zmień nazwę
                    </button>
                  </span>
                </p>
              )}
              {(lookup === 'notfound' || editName) && (
                <div className="grid gap-1.5">
                  {lookup === 'notfound' && <p className="text-xs text-muted-foreground">Введіть назву компанії:</p>}
                  <Label htmlFor="companyName" className="sr-only">
                    {isOffice ? 'Nazwa biura' : 'Nazwa firmy'}
                  </Label>
                  <Input
                    id="companyName"
                    name="companyName"
                    placeholder={isOffice ? 'Nazwa biura' : 'Nazwa firmy'}
                    className="h-11"
                    value={companyName}
                    onChange={e => setCompanyName(e.target.value)}
                  />
                </div>
              )}
              {nipKnown && nipKnown === cleanNip && !nipTaken && (
                <Alert className="border-amber-200 bg-amber-50">
                  <Building2 className="h-4 w-4 text-amber-700" />
                  <AlertDescription className="text-sm text-amber-900">
                    Компанія з цим кодом уже є в MiSK. Якщо ви в ній працюєте, завершіть створення облікового запису:
                    після підтвердження e-mail кодом ми надішлемо її власнику запит на ваше приєднання.
                  </AlertDescription>
                </Alert>
              )}
              {nipTaken && (
                <Alert className="border-amber-200 bg-amber-50">
                  <Building2 className="h-4 w-4 text-amber-700" />
                  <AlertDescription className="text-sm text-amber-900">
                    Компанія з кодом {nipTaken.nip} уже є в MiSK.{' '}
                    {nipTaken.notified
                      ? 'Ми надіслали її власнику запит на ваше приєднання. '
                      : 'Без згоди її адміністратора ви не побачите її даних. '}
                    Введіть код іншої компанії або залиште поле порожнім.
                  </AlertDescription>
                </Alert>
              )}
            </div>

            {!embedded && (
              <div className="grid gap-1.5">
                <Label htmlFor="signup-source" className="font-normal text-muted-foreground">
                  {SIGNUP_SOURCE_TEXTS.label}
                </Label>
                <select
                  id="signup-source"
                  value={signupSource}
                  onChange={e => setSignupSource(e.target.value)}
                  className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base text-foreground md:text-sm"
                >
                  <option value="">{SIGNUP_SOURCE_TEXTS.choose}</option>
                  {SIGNUP_SOURCES.map(o => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <Button type="submit" className="h-12 w-full text-base" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {busy ? 'Zakładam konto…' : isOffice ? 'Załóż konto biura' : 'Załóż konto'}
            </Button>

            <p className="text-xs leading-snug text-muted-foreground">
              Na e-mail wyślemy 6-cyfrowy kod do potwierdzenia. Zakładając konto, akceptujesz{' '}
              <Link href="/regulamin" target="_blank" className="underline underline-offset-2">
                regulamin
              </Link>{' '}
              z{' '}
              <Link href="/umowa-powierzenia" target="_blank" className="underline underline-offset-2">
                umową powierzenia danych
              </Link>{' '}
              i{' '}
              <Link href="/polityka-prywatnosci" target="_blank" className="underline underline-offset-2">
                polityką prywatności
              </Link>
              .
            </p>
          </form>

          <p className="mt-4 text-center text-sm">
            <span className="text-muted-foreground">Masz już konto? </span>
            <Link href="/login" className="font-medium text-primary hover:underline">
              Zaloguj się
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
