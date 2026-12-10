'use client'

import { REF_TEXTS } from '@/lib/referral-program/texts'
import { useState, useEffect, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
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
import { TaxFormFields, type TaxFormValue } from '@/components/company/tax-form-fields'
import { noKrs, taxFieldsFromRegistry } from '@/lib/tax-forms'
import { VisitorChatWidget } from '@/components/visitor-chat/visitor-chat-widget'
import { JOIN_POSITIONS } from '@/lib/join-positions'
import { EmailCodeDialog } from '@/components/auth/email-code-dialog'

interface AccountantInfo {
  name: string
  email: string
}

function RegisterForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const refCode = searchParams.get('ref')
  // Program polecający: link /p/KOD prowadzi tu z ?pol=KOD (kod zapisany też w ciasteczku)
  const programCode = searchParams.get('pol')
  // Rejestracja z zaproszenia: po założeniu konta wracamy na stronę zaproszenia
  const nextParam = searchParams.get('next')
  // Dołączanie do firmy (zaproszenie) albo zaproszenie protokolanta: konto bez zakładania własnej firmy
  const joining = !!nextParam && (nextParam.startsWith('/join') || nextParam.startsWith('/protokolant/zaproszenie/'))
  const inviteEmail = searchParams.get('email') ?? ''
  // Token zaproszenia: z parametru invite albo z adresu powrotu /join/<token>
  const inviteToken = searchParams.get('invite') ?? nextParam?.match(/^\/join\/([^/?#]+)/)?.[1] ?? null
  const [invite, setInvite] = useState<{ email: string; company: string } | null>(null)
  const { clearSession } = useAuth()
  // Kim jest osoba zakładająca konto: firma (przedsiębiorca) albo biuro rachunkowe / księgowa.
  // Wybór tylko przy zwykłej rejestracji – link polecający biura i zaproszenie do firmy zawsze zakładają konto firmy.
  const canChooseType = !joining && !refCode && !inviteToken
  const [accountType, setAccountType] = useState<'company' | 'office'>(
    canChooseType && searchParams.get('typ') === 'biuro' ? 'office' : 'company',
  )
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
            email: data.accountant.email,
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
      setError('Hasła nie są identyczne')
      return
    }

    if (formData.password.length < 8) {
      setPasswordError('Hasło musi mieć co najmniej 8 znaków')
      return
    }
    setPasswordError(null)

    if (isOffice && (!formData.nip.replace(/\D/g, '') || !formData.companyName.trim())) {
      setError('Podaj NIP i nazwę biura rachunkowego')
      return
    }

    setIsSubmitting(true)
    try {
      const payload = {
        ...formData,
        referralCode: refCode,
        programCode: programCode ?? undefined,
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
        accountType: isOffice ? 'office' : 'company',
      }
      
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (response.status === 202 || (!response.ok && response.status !== 409)) {
        const j = await response.clone().json().catch(() => ({}))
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
        router.push(isOffice ? '/login?registered=true&typ=biuro' : joining || nextParam?.startsWith('/protokolant/zaproszenie-firmy/') ? `/login?registered=true&next=${encodeURIComponent(nextParam!)}` : '/login?registered=true')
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
      const res = await fetch('/api/auth/check-nip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nip: nipExists.nip,
          name: formData.name,
          email: formData.email,
          phone: formData.phone,
          position: joinDetails.position,
          message: joinDetails.message,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.exists || !json?.notified) throw new Error(json?.error || 'Nie udało się wysłać')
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
    setFormData(prev => ({ ...prev, nip: '', companyName: '', regon: '', krs: '', address: '', city: '', postalCode: '' }))
    // forma prawna, opodatkowanie i PKD też nie zostają po zajętej firmie
    setTaxForm(prev => ({ ...prev, legal_form: null, tax_form: 'not_set', ryczalt_rate: null, accounting_records: null, pkd_main: null, ip_box: false }))
    lastLookupNip.current = null
    setTimeout(() => {
      const el = document.getElementById('nip')
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el?.focus()
    }, 0)
  }

  /**
   * Sprawdza od razu (po wpisaniu NIP / przed pobraniem danych), czy firma jest już w systemie.
   * Jeśli tak – serwer sam zgłasza próbę właścicielowi i superadminowi. Zwraca true, gdy NIP zajęty.
   */
  const checkNipTaken = async (raw: string): Promise<boolean> => {
    const nip = raw.replace(/\D/g, '')
    if (nip.length !== 10 || joining) return false
    if (checkedNip === nip) return false
    try {
      const res = await fetch('/api/auth/check-nip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nip, name: formData.name, email: formData.email, phone: formData.phone }),
      })
      const data = await res.json().catch(() => ({}))
      if (data?.exists) {
        showNipTaken(nip, !!data.notified)
        return true
      }
      setCheckedNip(nip)
      setNipExists(null)
    } catch {
      // przy błędzie sieci sprawdzi to jeszcze rejestracja
    }
    return false
  }

  // Pobierz dane firmy z API company-by-nip
  const fetchFromGUS = async () => {
    const nip = formData.nip.replace(/[\s-]/g, '')
    
    if (!nip || nip.length !== 10) {
      toast.error('Wprowadź poprawny NIP (10 cyfr)')
      return
    }

    setIsFetchingGUS(true)
    setGusSource(null)
    
    try {
      // Sprawdzenie „czy firma już jest w systemie” i rejestry równolegle (wcześniej po kolei)
      const [taken, response] = await Promise.all([checkNipTaken(nip), fetch(`/api/company-by-nip?nip=${nip}&pkd=1`)])
      if (taken) return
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
          'CEIDG': 'CEIDG',
          'GUS': 'GUS REGON',
          'VAT_WHITELIST': 'rejestru VAT',
        }
        setGusSource(sourceLabels[data.source] || data.source)
        toast.success(`Pobrano dane z ${sourceLabels[data.source] || data.source}`)
      } else {
        // Nie zostawiamy danych poprzednio pobranej firmy pod nowym NIP-em
        if (lastLookupNip.current && lastLookupNip.current !== nip) {
          setFormData(prev => ({ ...prev, companyName: '', regon: '', krs: '', address: '', city: '', postalCode: '' }))
          setTaxForm(prev => ({ ...prev, legal_form: null, tax_form: 'not_set', ryczalt_rate: null, accounting_records: null, pkd_main: null, ip_box: false }))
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
                Firma o NIP {joinRequestNip} jest już w systemie. Administrator tej firmy dostał prośbę o dołączenie
                Twojego konta z firmą. Dopóki jej nie zaakceptuje, nie widzisz danych tej firmy, a Twoje konto działa
                osobno.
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
      <Link
        href="/welcome"
        className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Strona główna
      </Link>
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
              <div role="radiogroup" aria-label="Rodzaj konta" className="grid grid-cols-2 gap-2">
                {([
                  { value: 'company', title: 'Prowadzę firmę', hint: 'konto firmy (klienta biura)' },
                  { value: 'office', title: 'Jestem księgową / biurem rachunkowym', hint: 'panel biura dla klientów' },
                ] as const).map(o => (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={accountType === o.value}
                    onClick={() => setAccountType(o.value)}
                    className={
                      'rounded-lg border px-3 py-2 text-left text-sm transition ' +
                      (accountType === o.value
                        ? 'border-primary bg-primary/5 font-medium text-foreground'
                        : 'text-muted-foreground hover:border-foreground/30')
                    }
                  >
                    <span className="block">{o.title}</span>
                    <span className="block text-xs font-normal text-muted-foreground">{o.hint}</span>
                  </button>
                ))}
              </div>
              {isOffice && (
                <p className="text-xs text-muted-foreground">
                  Po zalogowaniu trafisz do panelu biura. Klientów dodasz przez „Mój link” (link polecający) albo zaproszenie do firmy.
                  Podaj NIP i nazwę swojego biura – możesz w nim prowadzić także własną księgowość.
                </p>
              )}
            </div>
          )}

          {/* Referral Code Info */}
          {isCodeValid && accountantInfo && (
            <Alert className="mb-6 border-green-200 bg-green-50">
              <CheckCircle2 className="h-4 w-4 text-green-600" />
              <AlertDescription className="text-green-800">
                <div className="font-medium">Zostaniesz klientem księgowej:</div>
                <div className="flex items-center gap-2 mt-1">
                  <Badge variant="secondary" className="bg-green-100 text-green-800">
                    {accountantInfo.name}
                  </Badge>
                </div>
                <p className="text-sm mt-2 text-green-700">
                  Po rejestracji {accountantInfo.name} będzie Twoją główną księgową i będzie mieć dostęp do Twoich dokumentów.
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
              <p className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm">{REF_TEXTS.registerBannerSimple}</p>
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
                    placeholder="Jan Kowalski"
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
                    Adres z zaproszenia do firmy {invite.company}. Nie można go zmienić, żeby konto trafiło do właściwej firmy.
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
                    placeholder="+48 600 000 000"
                    value={formData.phone}
                    onChange={handleChange}
                    className="pl-10"
                  />
                </div>
              </div>

              {!joining && (
              <>
              {/* Company Info - NIP z przyciskiem GUS */}
              <div className="grid gap-2">
                <Label htmlFor="nip">{isOffice ? 'NIP biura rachunkowego' : 'NIP firmy'}</Label>
                <div className="flex gap-2">
                  <Input
                    id="nip"
                    name="nip"
                    placeholder="0000000000"
                    value={formData.nip}
                    onChange={handleChange}
                    onBlur={() => void checkNipTaken(formData.nip)}
                    className="flex-1"
                  />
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
                </div>
                <p className="text-xs text-muted-foreground">
                  Wpisz NIP i kliknij przycisk, aby pobrać dane firmy
                </p>
                {nipExists && (
                  <Alert className="border-amber-200 bg-amber-50">
                    <Building2 className="h-4 w-4 text-amber-700" />
                    <AlertDescription className="text-amber-900 space-y-2">
                      <p className="font-medium">Firma o NIP {nipExists.nip} jest już zarejestrowana.</p>
                      {nipExists.notified ? (
                        <p className="text-sm">
                          Twoje dane zostały wysłane do właściciela firmy z prośbą o dołączenie. Gdy ją zatwierdzi,
                          dostaniesz e-mail i wiadomość WhatsApp, że możesz się zalogować. Bez jego zgody nie zobaczysz
                          danych tej firmy.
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
                      <p className="text-sm font-medium">Podaj NIP innej firmy, którą chcesz prowadzić.</p>
                    </AlertDescription>
                  </Alert>
                )}
              </div>

              {/* GUS Source Badge */}
              {gusSource && (
                <Alert className="border-blue-200 bg-blue-50">
                  <CheckCircle2 className="h-4 w-4 text-blue-600" />
                  <AlertDescription className="text-blue-800">
                    Dane pobrane z rejestru <Badge variant="secondary" className="ml-1">{gusSource}</Badge>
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
                    placeholder={isOffice ? 'Biuro Rachunkowe Kowalska' : 'Moja Firma Sp. z o.o.'}
                    value={formData.companyName}
                    onChange={handleChange}
                    className="pl-10"
                  />
                </div>
              </div>

              {/* REGON i KRS (KRS tylko dla spółek – JDG i s.c. go nie mają) */}
              <div className={noKrs(taxForm.legal_form) ? 'grid gap-4' : 'grid grid-cols-2 gap-4'}>
                <div className="grid gap-2">
                  <Label htmlFor="regon">REGON</Label>
                  <Input
                    id="regon"
                    name="regon"
                    placeholder="000000000"
                    value={formData.regon}
                    onChange={handleChange}
                  />
                </div>
                {!noKrs(taxForm.legal_form) && (
                <div className="grid gap-2">
                  <Label htmlFor="krs">KRS (dla spółek)</Label>
                  <Input
                    id="krs"
                    name="krs"
                    placeholder="0000000000"
                    value={formData.krs}
                    onChange={handleChange}
                  />
                </div>
                )}
              </div>

              {/* Adres */}
              <div className="grid gap-2">
                <Label htmlFor="address">Adres</Label>
                <Input
                  id="address"
                  name="address"
                  placeholder="ul. Przykładowa 1/2"
                  value={formData.address}
                  onChange={handleChange}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="postalCode">Kod pocztowy</Label>
                  <Input
                    id="postalCode"
                    name="postalCode"
                    placeholder="00-000"
                    value={formData.postalCode}
                    onChange={handleChange}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="city">Miasto</Label>
                  <Input
                    id="city"
                    name="city"
                    placeholder="Warszawa"
                    value={formData.city}
                    onChange={handleChange}
                  />
                </div>
              </div>

              {/* Forma prawna i opodatkowanie */}
              <div className="grid gap-2 rounded-lg border p-3">
                <p className="text-sm font-medium">Forma prawna i opodatkowanie</p>
                <p className="text-xs text-muted-foreground">
                  Od tego zależy, jakie księgi prowadzimy (KPiR, ewidencja ryczałtu albo pełna księgowość). Nie wiesz? Zostaw
                  „Nie ustawiono” – księgowa uzupełni.
                </p>
                <TaxFormFields idPrefix="reg-tax" value={taxForm} onChange={setTaxForm} />
              </div>

              {/* Osoba zakładająca firmę jest jej Właścicielem (pełny dostęp); innym nadaje role w Dostępach firmy */}
              {!isOffice && (
                <p className="text-xs text-muted-foreground">
                  Zakładając firmę, zostajesz jej Właścicielem z pełnym dostępem. Inne osoby zaprosisz później w Firma → Dostępy firmy.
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
                    onChange={(e) => {
                      handleChange(e)
                      if (passwordError) setPasswordError(null)
                    }}
                    className={`pl-10 ${passwordError ? 'border-red-500' : ''}`}
                    required
                  />
                </div>
                {passwordError && (
                  <p className="text-sm text-red-500">{passwordError}</p>
                )}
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
                    className="pl-10"
                    required
                  />
                </div>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Rejestrując się, akceptujesz{' '}
              <Link href="/regulamin" target="_blank" className="text-primary hover:underline">
                regulamin
              </Link>
              {' '}wraz z{' '}
              <Link href="/umowa-powierzenia" target="_blank" className="text-primary hover:underline">
                umową powierzenia danych
              </Link>
              {' '}i potwierdzasz zapoznanie się z{' '}
              <Link href="/polityka-prywatnosci" target="_blank" className="text-primary hover:underline">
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

export default function RegisterPage() {
  return (
    <>
    <Suspense fallback={
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6 text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4" />
            <p className="text-muted-foreground">Ładowanie...</p>
          </CardContent>
        </Card>
      </div>
    }>
      <RegisterForm />
    </Suspense>
    <VisitorChatWidget />
    </>
  )
}
