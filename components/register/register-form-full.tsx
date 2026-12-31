'use client'

import { COMPANY_REGISTRY_LOOKUP, TAX_ID_T, isValidUaCompanyCode, hasCompanyCodeLength } from '@/lib/country/ua/ids'
import { REF_TEXTS } from '@/lib/referral-program/texts'
import { useState, useEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { COMPANY } from '@/lib/company/info'
import Image from 'next/image'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { ArrowLeft, CheckCircle2, User, Mail, Lock, Phone, Building2, Search, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import type { TaxFormValue } from '@/components/company/tax-form-fields'
import { taxFieldsFromRegistry } from '@/lib/tax-forms'
import { JOIN_POSITIONS } from '@/lib/join-positions'
import { EmailCodeDialog } from '@/components/auth/email-code-dialog'
import {
  SIGNUP_DETAILS_MAX,
  SIGNUP_SOURCE_ASKS_PERSON,
  SIGNUP_SOURCE_TEXTS,
  SIGNUP_SOURCES,
} from '@/lib/signup-source/core'

interface AccountantInfo {
  name: string
}

/**
 * Pełny formularz rejestracji (wersja do 19.12.2026) – zapasowy: zaproszenia do firmy, link księgowej (?ref=),
 * adres z ?formularz=pelny albo REGISTER_FORM_DEFAULT = 'pelny' (lib/register/variant.ts).
 */
export function RegisterFormFull() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const refCode = searchParams.get('ref')
  // Program polecający: link /p/KOD prowadzi tu z ?pol=KOD (kod zapisany też w ciasteczku)
  const programCode = searchParams.get('pol')
  // Link z WhatsAppa MiSKi (lib/whatsapp/guest-core.ts): token numeru, na który MiSKa wysłała link
  const waToken = searchParams.get('wa')
  const [waPhone, setWaPhone] = useState<string | null>(null)
  // Rejestracja z zaproszenia: po założeniu konta wracamy na stronę zaproszenia
  const nextParam = searchParams.get('next')
  // Dołączanie do firmy (zaproszenie) albo zaproszenie protokolanta: konto bez zakładania własnej firmy
  const joining = !!nextParam && (nextParam.startsWith('/join') || nextParam.startsWith('/protokolant/zaproszenie/'))
  const inviteEmail = searchParams.get('email') ?? ''
  // Token zaproszenia: z parametru invite albo z adresu powrotu /join/<token>
  const inviteToken = searchParams.get('invite') ?? nextParam?.match(/^\/join\/([^/?#]+)/)?.[1] ?? null
  const [invite, setInvite] = useState<{ email: string; company: string } | null>(null)
  const { clearSession, login } = useAuth()
  // Kim jest osoba zakładająca konto: firma (przedsiębiorca) albo biuro rachunkowe / księgowa.
  // Wybór tylko przy zwykłej rejestracji – link polecający biura i zaproszenie do firmy zawsze zakładają konto firmy.
  const canChooseType = !joining && !refCode && !inviteToken
  // 'client' = „Chcę być klientem tego biura” (link polecający księgowej/biura): firma od razu przypięta do polecającej
  const [accountType, setAccountType] = useState<'client' | 'company' | 'office'>(
    // Od 19.12.2026 rejestrują się tylko firmy i biura rachunkowe (bez „Nie mam jeszcze firmy”; ?typ=nowa-firma = firma)
    canChooseType && searchParams.get('typ') === 'biuro'
      ? 'office'
      : canChooseType && programCode && searchParams.get('klient') !== '0'
        ? 'client'
        : 'company',
  )
  // Kto poleca (link /p/KOD → strona powitalna /polecenie/KOD → tutaj z ?pol=KOD)
  const [referrer, setReferrer] = useState<{ name: string; officeName: string | null; isOffice: boolean } | null>(null)
  const officeReferral = canChooseType && !!referrer?.isOffice
  const asClient = officeReferral && accountType === 'client'
  const referrerOffice = referrer?.officeName && referrer.officeName !== referrer.name ? referrer.officeName : null
  const isOffice = canChooseType && accountType === 'office'

  const [accountantInfo, setAccountantInfo] = useState<AccountantInfo | null>(null)
  const [isValidatingCode, setIsValidatingCode] = useState(false)
  const [isCodeValid, setIsCodeValid] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isFetchingGUS, setIsFetchingGUS] = useState(false)
  const [gusSource, setGusSource] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Konto z tym adresem już jest (np. księgowa dodana wcześniej): pokaż przejście do logowania
  const [emailTaken, setEmailTaken] = useState(false)
  // NIP należy do firmy, która już jest w systemie: konto powstało osobno, a do właściciela poszła prośba
  const [joinRequestNip, setJoinRequestNip] = useState<string | null>(null)
  // Podany NIP jest już zarejestrowany: osoba wybiera – prośba do administratora firmy albo inny NIP
  /** NIP z formularza jest już w MiSK (informacja przed wysłaniem formularza) */
  const [nipKnown, setNipKnown] = useState<string | null>(null)
  const [nipExists, setNipExists] = useState<{ nip: string; notified: boolean } | null>(null)
  const [checkedNip, setCheckedNip] = useState<string | null>(null)
  // Uzupełnienie prośby do właściciela: funkcja w firmie i wiadomość
  const [joinDetails, setJoinDetails] = useState<{ position: string; message: string; busy: boolean; sent: boolean }>({
    position: '',
    message: '',
    busy: false,
    sent: false,
  })
  const [passwordError, setPasswordError] = useState<string | null>(null)
  // „Skąd się o nas dowiedziałeś?” (nie pytamy osób z zaproszenia do firmy – wiedzą od pracodawcy)
  const [signupSource, setSignupSource] = useState('')
  const [signupDetails, setSignupDetails] = useState('')
  const asksPerson = SIGNUP_SOURCE_ASKS_PERSON.has(signupSource)
  // Forma prawna i opodatkowania firmy – od nich zależą moduły księgowości (KPiR / pełna księgowość, CIT)
  const [taxForm, setTaxForm] = useState<TaxFormValue>({
    legal_form: null,
    tax_form: 'not_set',
    ryczalt_rate: null,
    accounting_records: null,
    pkd_main: null,
    ip_box: false,
  })

  const [formData, setFormData] = useState({
    name: '',
    email: inviteEmail,
    phone: '',
    password: '',
    confirmPassword: '',
    companyName: '',
    nip: '',
    regon: '',
    krs: '',
    address: '',
    city: '',
    postalCode: '',
    role: 'owner' as 'administrator' | 'owner',
  })

  // Rejestracja z zaproszenia: e-mail musi być ten z zaproszenia (blokujemy pole; serwer też to sprawdza)
  useEffect(() => {
    if (!inviteToken) return
    fetch(`/api/join/${encodeURIComponent(inviteToken)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(j => {
        if (j.success && j.registerEmail) {
          setInvite({ email: j.registerEmail, company: j.company })
          setFormData(prev => ({
            ...prev,
            email: j.registerEmail,
            name: prev.name || j.registerName || '',
            phone: prev.phone || j.registerPhone || '',
          }))
        }
      })
      .catch(() => undefined)
  }, [inviteToken])

  useEffect(() => {
    if (!programCode || inviteToken) return
    fetch(`/api/polecenie/${encodeURIComponent(programCode)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (j?.valid) setReferrer({ name: j.name, officeName: j.officeName ?? null, isOffice: !!j.isOffice })
        if (!j?.valid || !j.isOffice) setAccountType(t => (t === 'client' ? 'company' : t))
      })
      .catch(() => setAccountType(t => (t === 'client' ? 'company' : t)))
  }, [programCode, inviteToken])

  // Numer WhatsApp z linku MiSKi: pokazujemy go w polu „Telefon” (po rejestracji od razu w koncie)
  useEffect(() => {
    if (!waToken) return
    fetch(`/api/auth/wa-register?t=${encodeURIComponent(waToken)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(j => {
        if (!j.success) return
        setWaPhone(j.phoneLabel || j.phone)
        setFormData(prev => ({ ...prev, phone: j.phone }))
      })
      .catch(() => undefined)
  }, [waToken])

  // Validate referral code on load
  useEffect(() => {
    if (refCode) {
      validateReferralCode(refCode)
    }
  }, [refCode])

  const validateReferralCode = async (code: string) => {
    setIsValidatingCode(true)
    try {
      const response = await fetch(`/api/referral/${code}`)
      if (response.ok) {
        const data = await response.json()
        if (data.valid) {
          setIsCodeValid(true)
          setAccountantInfo({
            name: data.accountant.name,
          })
        } else {
          setError('Ten link rejestracyjny jest nieaktywny lub wygasł')
        }
      } else {
        setError('Nieprawidłowy link rejestracyjny')
      }
    } catch {
      setError('Nie udało się zweryfikować linku')
    } finally {
      setIsValidatingCode(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    await submitRegistration()
  }

  // Kod z e-maila (potwierdzenie adresu przed założeniem konta)
  const [codeStep, setCodeStep] = useState<{ email: string; error: string | null } | null>(null)
  const emailCodeRef = useRef('')
  const lastNipActionRef = useRef<'request' | undefined>(undefined)

  const submitRegistration = async (existingNipAction?: 'request') => {
    lastNipActionRef.current = existingNipAction
    setError(null)
    setEmailTaken(false)

    // Validation
    if (formData.password !== formData.confirmPassword) {
      setError('Hasła nie są takie same. Wpisz to samo hasło w obu polach.')
      return
    }

    if (formData.password.length < 8) {
      setPasswordError('Hasło musi mieć co najmniej 8 znaków')
      return
    }
    setPasswordError(null)

    if (isOffice && (!formData.nip.replace(/\D/g, '') || !formData.companyName.trim())) {
      setError('Введіть код ЄДРПОУ або РНОКПП і назву бухгалтерської компанії')
      return
    }
    if (!joining && formData.nip.trim() && !isValidUaCompanyCode(formData.nip)) {
      setError(TAX_ID_T.invalid)
      return
    }

    setIsSubmitting(true)
    try {
      const payload = {
        ...formData,
        referralCode: refCode,
        programCode: programCode ?? undefined,
        attachToReferrer: asClient || undefined,
        waToken: waPhone && waToken ? waToken : undefined,
        inviteToken: inviteToken ?? undefined,
        legalForm: taxForm.legal_form,
        taxForm: taxForm.tax_form,
        ryczaltRate: taxForm.ryczalt_rate,
        accountingRecords: taxForm.accounting_records,
        pkdMain: taxForm.pkd_main,
        ipBox: taxForm.ip_box,
        email: invite ? invite.email : formData.email,
        existingNipAction,
        emailCode: emailCodeRef.current || undefined,
        signupSource: joining ? undefined : signupSource || undefined,
        signupSourceDetails: joining ? undefined : signupDetails.trim() || undefined,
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
          // Serwer wysłał kod (202) albo kod był zły/wygasł (400): pokazujemy okno z kodem
          setCodeStep({ email: String(payload.email ?? ''), error: response.status === 202 ? null : j.error || null })
          if (response.status === 202) emailCodeRef.current = ''
          return
        }
      }
      setCodeStep(null)

      if (response.ok) {
        const okData = await response.json().catch(() => ({}))
        if (okData?.nipExists) {
          showNipTaken(okData.nip || formData.nip, !!okData.notified)
          return
        }
        if (okData?.joinRequestSent) {
          clearSession()
          setJoinRequestNip(okData.joinRequestNip || formData.nip)
          return
        }
        // Clear any existing session (both localStorage and React state) before redirecting to login
        clearSession()
        toast.success(isOffice ? 'Konto biura zostało utworzone!' : 'Konto zostało utworzone!')
        // Od razu logujemy tym samym hasłem (adres już potwierdzony kodem), żeby nie wpisywać go drugi raz.
        // Ekran logowania z zalogowaną osobą sam przekierowuje do `next` albo do jej panelu.
        const regEmail = String(payload.email ?? '')
        const auto = await login(regEmail, String(payload.password ?? ''), 'session').catch(() => ({ success: false }))
        if (auto.success) {
          try {
            window.localStorage.setItem('last_login_email', regEmail.trim().toLowerCase())
          } catch {
            /* brak dostępu do storage */
          }
        }
        router.push(
          isOffice
            ? '/login?registered=true&typ=biuro'
            : joining || nextParam?.startsWith('/protokolant/zaproszenie-firmy/')
              ? `/login?registered=true&next=${encodeURIComponent(nextParam!)}`
              : '/login?registered=true',
        )
      } else {
        const data = await response.json()
        setError(data.error || 'Nie udało się utworzyć konta')
        setEmailTaken(data.code === 'email_taken')
      }
    } catch {
      setError('Wystąpił błąd podczas rejestracji')
    } finally {
      setIsSubmitting(false)
    }
  }

  const passwordsMatch = !!formData.confirmPassword && formData.password === formData.confirmPassword
  // Różnicę pokazujemy, gdy powtórzone hasło jest już tak długie jak pierwsze (albo wpisane inaczej od początku)
  const passwordsDiffer =
    !!formData.confirmPassword &&
    formData.password !== formData.confirmPassword &&
    (formData.confirmPassword.length >= formData.password.length ||
      !formData.password.startsWith(formData.confirmPassword))

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({
      ...prev,
      [e.target.name]: e.target.value,
    }))
  }

  // NIP zajęty: czyścimy NIP i dane firmy, wracamy kursorem do pola NIP (osoba podaje inny podmiot)
  // NIP ostatnio pobranej firmy: ten sam podmiot zachowuje wybraną formę opodatkowania
  const lastLookupNip = useRef<string | null>(null)

  // Wysyła właścicielowi funkcję w firmie i wiadomość (ta sama prośba – konto dalej nie powstaje)
  const sendJoinDetails = async () => {
    if (!nipExists) return
    setJoinDetails(d => ({ ...d, busy: true }))
    try {
      // Ta sama trasa co rejestracja: adres jest już potwierdzony kodem, a konto przy zajętym NIP nie powstaje.
      // /api/auth/check-nip bez logowania mówi tylko tak/nie i niczego nie wysyła.
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name,
          email: formData.email,
          phone: formData.phone,
          password: formData.password,
          nip: nipExists.nip,
          companyName: `Код ${nipExists.nip}`,
          accountType: isOffice ? 'office' : 'company',
          emailCode: emailCodeRef.current || undefined,
          requesterPosition: joinDetails.position,
          requestMessage: joinDetails.message,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.nipExists || !json?.notified) throw new Error(json?.error || 'Nie udało się wysłać')
      setJoinDetails(d => ({ ...d, sent: true }))
      toast.success('Wysłaliśmy właścicielowi firmy, kim jesteś')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się wysłać')
    } finally {
      setJoinDetails(d => ({ ...d, busy: false }))
    }
  }

  const showNipTaken = (nip: string, notified: boolean) => {
    setNipExists({ nip, notified })
    setJoinDetails({ position: '', message: '', busy: false, sent: false })
    setGusSource(null)
    setFormData(prev => ({
      ...prev,
      nip: '',
      companyName: '',
      regon: '',
      krs: '',
      address: '',
      city: '',
      postalCode: '',
    }))
    // forma prawna, opodatkowanie i PKD też nie zostają po zajętej firmie
    setTaxForm(prev => ({
      ...prev,
      legal_form: null,
      tax_form: 'not_set',
      ryczalt_rate: null,
      accounting_records: null,
      pkd_main: null,
      ip_box: false,
    }))
    lastLookupNip.current = null
    setTimeout(() => {
      const el = document.getElementById('nip')
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el?.focus()
    }, 0)
  }

  /**
   * Sprawdza od razu (po wpisaniu NIP / razem z pobraniem danych), czy firma jest już w systemie.
   * Sama informacja: formularz zostaje wypełniony, a prośba do właściciela idzie z rejestracji,
   * po potwierdzeniu e-maila kodem.
   */
  const checkNipTaken = async (raw: string): Promise<void> => {
    const nip = raw.replace(/\D/g, '')
    if (!hasCompanyCodeLength(nip) || joining || checkedNip === nip) return
    try {
      const res = await fetch('/api/auth/check-nip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nip }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return
      setCheckedNip(nip)
      setNipKnown(data?.exists ? nip : null)
      setNipExists(null)
    } catch {
      // przy błędzie sieci sprawdzi to jeszcze rejestracja
    }
  }

  // Pobierz dane firmy z API company-by-nip
  const fetchFromGUS = async () => {
    const nip = formData.nip.replace(/[\s-]/g, '')

    if (!isValidUaCompanyCode(nip)) {
      toast.error(TAX_ID_T.format)
      return
    }

    setIsFetchingGUS(true)
    setGusSource(null)

    try {
      // Sprawdzenie „czy firma już jest w systemie” i rejestry równolegle (wcześniej po kolei)
      const [, response] = await Promise.all([checkNipTaken(nip), fetch(`/api/company-by-nip?nip=${nip}&pkd=1`)])
      const data = await response.json()

      if (response.ok && data.name) {
        // Każde pobranie podmienia wszystkie dane z rejestru (nic nie zostaje po poprzedniej firmie)
        setFormData(prev => ({
          ...prev,
          companyName: data.name || '',
          regon: data.regon || '',
          krs: data.krs || '',
          address: data.street || '',
          city: data.city || '',
          postalCode: data.postalCode || '',
        }))
        // Forma prawna (CEIDG = JDG, KRS = spółka) i PKD z rejestru; opodatkowanie czyszczone przy innej firmie
        const sameEntity = lastLookupNip.current === nip
        setTaxForm(prev => ({ ...prev, ...taxFieldsFromRegistry(prev, data, { sameEntity }) }))
        lastLookupNip.current = nip

        const sourceLabels: Record<string, string> = {
          CEIDG: 'CEIDG',
          GUS: 'GUS REGON',
          VAT_WHITELIST: 'rejestru VAT',
        }
        setGusSource(sourceLabels[data.source] || data.source)
        toast.success(`Pobrano dane z ${sourceLabels[data.source] || data.source}`)
      } else {
        // Nie zostawiamy danych poprzednio pobranej firmy pod nowym NIP-em
        if (lastLookupNip.current && lastLookupNip.current !== nip) {
          setFormData(prev => ({ ...prev, companyName: '', regon: '', krs: '', address: '', city: '', postalCode: '' }))
          setTaxForm(prev => ({
            ...prev,
            legal_form: null,
            tax_form: 'not_set',
            ryczalt_rate: null,
            accounting_records: null,
            pkd_main: null,
            ip_box: false,
          }))
          lastLookupNip.current = null
        }
        toast.error('Nie znaleziono firmy. Wpisz dane ręcznie.')
      }
    } catch {
      toast.error('Błąd podczas pobierania danych')
    } finally {
      setIsFetchingGUS(false)
    }
  }

  if (isValidatingCode) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6 text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4" />
            <p className="text-muted-foreground">Weryfikowanie linku rejestracyjnego...</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (joinRequestNip) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background p-4">
        <Card className="w-full max-w-lg">
          <CardHeader className="text-center">
            <CardTitle className="text-2xl">Konto utworzone</CardTitle>
            <CardDescription>Wysłaliśmy prośbę do właściciela firmy</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Alert className="border-amber-200 bg-amber-50">
              <Building2 className="h-4 w-4 text-amber-700" />
              <AlertDescription className="text-amber-900">
                Компанія з кодом {joinRequestNip} уже є в системі. Адміністратор компанії отримав запит на приєднання
                вашого облікового запису. Поки він його не підтвердить, ви не бачите даних цієї компанії.
              </AlertDescription>
            </Alert>
            <p className="text-sm text-muted-foreground">
              Status prośby zobaczysz po zalogowaniu. Gdy właściciel ją zaakceptuje albo odrzuci, dostaniesz e-mail.
            </p>
            <Button className="w-full" onClick={() => router.push('/login?next=/join')}>
              Przejdź do logowania
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="relative flex items-center justify-center min-h-screen bg-background p-4 pt-14 sm:pt-4">
      <a
        href={COMPANY.homeUrl}
        className="absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Strona główna
      </a>
      <Card className="w-full max-w-lg">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-4">
            <div className="relative h-16 w-16 overflow-hidden rounded-lg">
              <Image
                src="/images/logo.webp"
                alt="MiSKA – Моя Інтерактивна Супер Бухгалтерка AI"
                fill
                className="object-cover"
              />
            </div>
          </div>
          <CardTitle className="text-2xl">MiSKA – Моя Інтерактивна Супер Бухгалтерка</CardTitle>
          <CardDescription>
            {isOffice
              ? 'Załóż konto biura rachunkowego i prowadź klientów w jednym panelu'
              : 'Zarejestruj się i zacznij korzystać z usług księgowych online'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {canChooseType && (
            <div className="mb-6 space-y-2">
              <p className="text-sm font-medium">Kim jesteś?</p>
              <div
                role="radiogroup"
                aria-label="Rodzaj konta"
                className={'grid gap-2 ' + (officeReferral ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2')}
              >
                {(
                  [
                    ...(officeReferral
                      ? ([
                          {
                            value: 'client',
                            title: `Chcę być klientem ${referrerOffice ?? 'tego biura'}`,
                            hint: `${referrer?.name} zostanie Twoją główną księgową`,
                          },
                        ] as const)
                      : []),
                    officeReferral
                      ? ({
                          value: 'company',
                          title: 'Prowadzę firmę i mam swoją księgową',
                          hint: 'konto firmy bez przypinania do biura',
                        } as const)
                      : ({ value: 'company', title: 'Firma', hint: 'prowadzę firmę' } as const),
                    {
                      value: 'office',
                      title: 'Biuro rachunkowe / Księgowa',
                      hint: 'panel biura dla klientów',
                    },
                  ] as const
                ).map(o => (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={accountType === o.value}
                    onClick={() => setAccountType(o.value)}
                    className={
                      'flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm transition ' +
                      (accountType === o.value
                        ? 'border-primary bg-primary/5 font-medium text-foreground'
                        : 'text-muted-foreground hover:border-foreground/30')
                    }
                  >
                    {/* kropka jak w przycisku wyboru: od razu widać, co jest zaznaczone */}
                    <span
                      aria-hidden="true"
                      className={
                        'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ' +
                        (accountType === o.value ? 'border-primary' : 'border-muted-foreground/50')
                      }
                    >
                      {accountType === o.value && <span className="h-2 w-2 rounded-full bg-primary" />}
                    </span>
                    <span>
                      <span className="block">{o.title}</span>
                      <span className="block text-xs font-normal text-muted-foreground">{o.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
              {isOffice && (
                <p className="text-xs text-muted-foreground">
                  Po zalogowaniu trafisz do panelu biura. Klientów dodasz w zakładce „Klienci”: przyciskiem „Zaproś
                  klienta” albo „Dodaj firmę”. Podaj kod i nazwę swojego biura – możesz w nim prowadzić także własną
                  księgowość.
                </p>
              )}
            </div>
          )}

          {/* Referral Code Info */}
          {isCodeValid && accountantInfo && (
            <Alert className="mb-6 border-green-200 bg-green-50">
              <CheckCircle2 className="h-4 w-4 text-green-700 dark:text-green-400" />
              <AlertDescription className="text-green-800">
                <div className="font-medium">Zostaniesz klientem księgowej:</div>
                <div className="flex items-center gap-2 mt-1">
                  <Badge variant="secondary" className="bg-green-100 text-green-800">
                    {accountantInfo.name}
                  </Badge>
                </div>
                <p className="text-sm mt-2 text-green-700">
                  Po rejestracji {accountantInfo.name} będzie Twoją główną księgową i będzie mieć dostęp do Twoich
                  dokumentów.
                </p>
              </AlertDescription>
            </Alert>
          )}

          {error && (
            <Alert variant="destructive" className="mb-6">
              <AlertDescription>
                {error}
                {emailTaken && (
                  <span className="mt-2 block">
                    <Link
                      href={nextParam ? `/login?next=${encodeURIComponent(nextParam)}` : '/login'}
                      className="font-semibold underline underline-offset-2"
                    >
                      Przejdź do logowania
                    </Link>
                    . Jeśli nie znasz hasła, poproś właściciela firmy lub administratora o nowe.
                  </span>
                )}
              </AlertDescription>
            </Alert>
          )}

          <EmailCodeDialog
            open={!!codeStep}
            email={codeStep?.email ?? ''}
            error={codeStep?.error ?? null}
            busy={isSubmitting}
            onSubmit={code => {
              emailCodeRef.current = code
              void submitRegistration(lastNipActionRef.current)
            }}
            onResend={() => {
              emailCodeRef.current = ''
              void submitRegistration(lastNipActionRef.current)
            }}
            onClose={() => {
              emailCodeRef.current = ''
              setCodeStep(null)
            }}
          />

          <form onSubmit={handleSubmit} className="space-y-4">
            {programCode && !inviteToken && (
              <p className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm">
                {asClient && referrer
                  ? `Zostaniesz klientem ${referrerOffice ?? 'biura'}: ${referrer.name} od razu będzie Twoją główną księgową i zobaczy dokumenty Twojej firmy. Pisać do niej możesz w „Wiadomościach”, kiedy Ci wygodnie.`
                  : referrer
                    ? `Zakładasz konto z polecenia: ${referrer.name}${referrerOffice ? ` (${referrerOffice})` : ''}.`
                    : REF_TEXTS.registerBannerSimple}
              </p>
            )}
            <div className="grid gap-4">
              {/* Personal Info */}
              <div className="grid gap-2">
                <Label htmlFor="name">Imię i nazwisko</Label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="name"
                    name="name"
                    placeholder="Олена Коваленко"
                    value={formData.name}
                    onChange={handleChange}
                    className="pl-10"
                    required
                  />
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="email">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    placeholder="jan@example.com"
                    value={formData.email}
                    onChange={handleChange}
                    readOnly={!!invite}
                    aria-readonly={!!invite}
                    className={invite ? 'pl-10 bg-muted text-muted-foreground cursor-not-allowed' : 'pl-10'}
                    required
                  />
                </div>
                {invite && (
                  <p className="text-xs text-muted-foreground">
                    Adres z zaproszenia do firmy {invite.company}. Nie można go zmienić, żeby konto trafiło do właściwej
                    firmy.
                  </p>
                )}
              </div>

              <div className="grid gap-2">
                <Label htmlFor="phone">Telefon</Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="phone"
                    name="phone"
                    placeholder="+380 50 123 45 67"
                    value={waPhone ?? formData.phone}
                    onChange={handleChange}
                    readOnly={!!waPhone}
                    aria-readonly={!!waPhone}
                    className={waPhone ? 'pl-10 bg-muted text-muted-foreground cursor-not-allowed' : 'pl-10'}
                  />
                </div>
                {waPhone && (
                  <p className="text-xs text-muted-foreground">
                    Numer WhatsApp z rozmowy z MiSKą. Po rejestracji od razu połączy się z Twoim kontem.
                  </p>
                )}
              </div>

              {!joining && (
                <>
                  {/* Company Info - NIP z przyciskiem GUS */}
                  <div className="grid gap-2">
                    <Label htmlFor="nip">
                      {isOffice
                        ? 'Код бухгалтерської компанії (ЄДРПОУ або РНОКПП)'
                        : 'Код компанії (ЄДРПОУ або РНОКПП)'}
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        id="nip"
                        name="nip"
                        inputMode="numeric"
                        placeholder="12345678"
                        value={formData.nip}
                        onChange={handleChange}
                        onBlur={() => void checkNipTaken(formData.nip)}
                        className="flex-1"
                      />
                      {COMPANY_REGISTRY_LOOKUP && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={fetchFromGUS}
                          disabled={isFetchingGUS || !formData.nip}
                          className="whitespace-nowrap"
                        >
                          {isFetchingGUS ? (
                            <Loader2 className="h-4 w-4 animate-spin mr-2" />
                          ) : (
                            <Search className="h-4 w-4 mr-2" />
                          )}
                          Pobierz dane
                        </Button>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {COMPANY_REGISTRY_LOOKUP
                        ? 'Wpisz NIP i kliknij przycisk, aby pobrać dane firmy'
                        : TAX_ID_T.manualHint}
                    </p>
                    {nipKnown && nipKnown === formData.nip.replace(/\D/g, '') && !nipExists && (
                      <Alert className="border-amber-200 bg-amber-50">
                        <Building2 className="h-4 w-4 text-amber-700" />
                        <AlertDescription className="text-sm text-amber-900">
                          Компанія з цим кодом уже є в MiSK. Якщо ви в ній працюєте, завершіть створення облікового
                          запису: після підтвердження e-mail кодом ми надішлемо її власнику запит на ваше приєднання.
                        </AlertDescription>
                      </Alert>
                    )}
                    {nipExists && (
                      <Alert className="border-amber-200 bg-amber-50">
                        <Building2 className="h-4 w-4 text-amber-700" />
                        <AlertDescription className="text-amber-900 space-y-2">
                          <p className="font-medium">Компанія з кодом {nipExists.nip} уже зареєстрована.</p>
                          {nipExists.notified ? (
                            <p className="text-sm">
                              Twoje dane zostały wysłane do właściciela firmy z prośbą o dołączenie. Gdy ją zatwierdzi,
                              dostaniesz e-mail i wiadomość WhatsApp, że możesz się zalogować. Bez jego zgody nie
                              zobaczysz danych tej firmy.
                            </p>
                          ) : (
                            <p className="text-sm">Bez zgody administratora tej firmy nie zobaczysz jej danych.</p>
                          )}
                          {nipExists.notified && !joinDetails.sent && (
                            <div className="space-y-2 rounded-md border border-amber-200 bg-white/70 p-2">
                              <Label htmlFor="join-position" className="text-sm text-amber-900">
                                Kim jesteś w tej firmie? (pomoże właścicielowi zdecydować)
                              </Label>
                              <select
                                id="join-position"
                                value={joinDetails.position}
                                onChange={e => setJoinDetails(d => ({ ...d, position: e.target.value }))}
                                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                              >
                                <option value="">Wybierz…</option>
                                {JOIN_POSITIONS.map(p => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                              </select>
                              <Input
                                aria-label="Wiadomość do właściciela"
                                maxLength={500}
                                placeholder="Wiadomość do właściciela (opcjonalnie)"
                                value={joinDetails.message}
                                onChange={e => setJoinDetails(d => ({ ...d, message: e.target.value }))}
                              />
                              <Button
                                type="button"
                                size="sm"
                                disabled={joinDetails.busy || (!joinDetails.position && !joinDetails.message.trim())}
                                onClick={sendJoinDetails}
                              >
                                {joinDetails.busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                                Wyślij właścicielowi
                              </Button>
                            </div>
                          )}
                          {joinDetails.sent && (
                            <p className="text-sm">Właściciel zobaczy przy Twojej prośbie, kim jesteś w firmie.</p>
                          )}
                          <p className="text-sm font-medium">Введіть код іншої компанії, яку хочете вести.</p>
                        </AlertDescription>
                      </Alert>
                    )}
                  </div>

                  {/* GUS Source Badge */}
                  {gusSource && (
                    <Alert className="border-blue-200 bg-blue-50">
                      <CheckCircle2 className="h-4 w-4 text-blue-600" />
                      <AlertDescription className="text-blue-800">
                        Dane pobrane z rejestru{' '}
                        <Badge variant="secondary" className="ml-1">
                          {gusSource}
                        </Badge>
                      </AlertDescription>
                    </Alert>
                  )}

                  {/* Company Name */}
                  <div className="grid gap-2">
                    <Label htmlFor="companyName">{isOffice ? 'Nazwa biura rachunkowego' : 'Nazwa firmy'}</Label>
                    <div className="relative">
                      <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="companyName"
                        name="companyName"
                        placeholder={isOffice ? 'Бухгалтерія Коваленко' : 'ТОВ «Моя компанія»'}
                        value={formData.companyName}
                        onChange={handleChange}
                        className="pl-10"
                      />
                    </div>
                  </div>

                  {/* REGON, KRS, adres i opodatkowanie nie są w formularzu (decyzja 19.12.2026): „Pobierz dane” zapisuje je
                      z rejestru, resztę uzupełnia onboarding po zalogowaniu albo księgowa */}
                  <p className="-mt-2 text-xs text-muted-foreground">
                    {gusSource && (formData.address || formData.city)
                      ? `Adres z rejestru: ${[formData.address, [formData.postalCode, formData.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}. `
                      : ''}
                    Pozostałe dane firmy uzupełnisz po zalogowaniu (albo zrobi to księgowa).
                  </p>

                  {/* Osoba zakładająca firmę jest jej Właścicielem (pełny dostęp); innym nadaje role w Dostępach firmy */}
                  {!isOffice && (
                    <p className="text-xs text-muted-foreground">
                      Zakładając firmę, zostajesz jej Właścicielem z pełnym dostępem. Inne osoby zaprosisz później w
                      Firma → Dostępy firmy.
                    </p>
                  )}
                </>
              )}

              {/* Password */}
              <div className="grid gap-2">
                <Label htmlFor="password">Hasło</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    placeholder="Minimum 8 znaków"
                    value={formData.password}
                    onChange={e => {
                      handleChange(e)
                      if (passwordError) setPasswordError(null)
                    }}
                    className={`pl-10 ${passwordError ? 'border-red-500' : ''}`}
                    required
                  />
                </div>
                {passwordError && <p className="text-sm text-red-500">{passwordError}</p>}
              </div>

              <div className="grid gap-2">
                <Label htmlFor="confirmPassword">Powtórz hasło</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="confirmPassword"
                    name="confirmPassword"
                    type="password"
                    placeholder="Powtórz hasło"
                    value={formData.confirmPassword}
                    onChange={handleChange}
                    aria-invalid={passwordsDiffer || undefined}
                    aria-describedby="confirmPassword-hint"
                    className={`pl-10 ${passwordsDiffer ? 'border-red-500' : passwordsMatch ? 'border-emerald-500' : ''}`}
                    required
                  />
                </div>
                {/* Hasło wpisane dwa razy i porównywane od razu – żeby nikt nie założył konta z literówką w haśle */}
                <p id="confirmPassword-hint" aria-live="polite" className="text-sm">
                  {passwordsDiffer ? (
                    <span className="text-red-600">Hasła nie są takie same</span>
                  ) : passwordsMatch ? (
                    <span className="text-emerald-700 dark:text-emerald-400">Hasła są takie same</span>
                  ) : null}
                </p>
              </div>
            </div>

            {!joining && (
              <div className="grid gap-2 rounded-lg border p-3">
                <Label htmlFor="signup-source">{SIGNUP_SOURCE_TEXTS.label}</Label>
                <select
                  id="signup-source"
                  value={signupSource}
                  onChange={e => setSignupSource(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                >
                  <option value="">{SIGNUP_SOURCE_TEXTS.choose}</option>
                  {SIGNUP_SOURCES.map(o => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                {signupSource && (
                  <>
                    <Label htmlFor="signup-source-details" className="text-xs font-normal text-muted-foreground">
                      {asksPerson ? SIGNUP_SOURCE_TEXTS.detailsPerson : SIGNUP_SOURCE_TEXTS.detailsOther}
                    </Label>
                    <Input
                      id="signup-source-details"
                      maxLength={SIGNUP_DETAILS_MAX}
                      placeholder={
                        asksPerson
                          ? SIGNUP_SOURCE_TEXTS.detailsPersonPlaceholder
                          : SIGNUP_SOURCE_TEXTS.detailsOtherPlaceholder
                      }
                      value={signupDetails}
                      onChange={e => setSignupDetails(e.target.value)}
                    />
                  </>
                )}
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Rejestrując się, akceptujesz{' '}
              <Link href="/regulamin" target="_blank" className="text-primary underline underline-offset-2">
                regulamin
              </Link>{' '}
              wraz z{' '}
              <Link href="/umowa-powierzenia" target="_blank" className="text-primary underline underline-offset-2">
                umową powierzenia danych
              </Link>{' '}
              i potwierdzasz zapoznanie się z{' '}
              <Link href="/polityka-prywatnosci" target="_blank" className="text-primary underline underline-offset-2">
                polityką prywatności
              </Link>
              . Akceptację zapiszemy po pierwszym zalogowaniu.
            </p>

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Rejestrowanie...' : isOffice ? 'Załóż konto biura' : 'Zarejestruj się'}
            </Button>
          </form>

          <div className="mt-6 text-center text-sm">
            <span className="text-muted-foreground">Masz już konto? </span>
            <Link href="/login" className="text-primary hover:underline font-medium">
              Zaloguj się
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
