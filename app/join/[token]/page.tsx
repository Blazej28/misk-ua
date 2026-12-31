'use client'

import { use, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Building2, Eye, EyeOff, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import { EmailCodeDialog } from '@/components/auth/email-code-dialog'
import { writeActiveCompanyId } from '@/lib/active-company'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface InviteInfo {
  company: string
  role: string
  status: 'pending' | 'accepted' | 'rejected' | 'revoked' | 'expired'
  email: string
  loggedInAs: string | null
  emailMatches: boolean
  hasAccount?: boolean
  registerEmail?: string | null
  registerName?: string | null
  registerPhone?: string | null
}

/**
 * Strona z linku w zaproszeniu do firmy.
 * Zaproszona osoba nie zakłada firmy: podaje tylko swoje dane i hasło (albo hasło do istniejącego konta)
 * i od razu trafia do firmy, która ją zaprosiła.
 */
export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const { isLoading, logout, login, currentUser } = useAuth()
  const [info, setInfo] = useState<InviteInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [mode, setMode] = useState<'register' | 'login'>('register')
  const [showPassword, setShowPassword] = useState(false)
  const [form, setForm] = useState({ name: '', phone: '', password: '', confirm: '' })
  const autoAccepted = useRef(false)
  // Kod z e-maila potwierdza, że adres z zaproszenia należy do tej osoby
  const [codeStep, setCodeStep] = useState<{ error: string | null } | null>(null)
  const self = `/join/${token}`

  useEffect(() => {
    if (isLoading) return
    fetch(`/api/join/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(j => {
        if (!j.success) return setError(j.error || 'Zaproszenie nie istnieje')
        setInfo(j)
        setMode(j.hasAccount ? 'login' : 'register')
        setForm(prev => ({
          ...prev,
          name: prev.name || j.registerName || '',
          phone: prev.phone || j.registerPhone || '',
        }))
      })
      .catch(() => setError('Brak połączenia'))
  }, [token, isLoading])

  const goToCompany = (userId: string | undefined, companyId: string | undefined | null) => {
    if (userId && companyId) writeActiveCompanyId(userId, companyId)
    toast.success(`Witaj w firmie ${info?.company ?? ''}`.trim())
    window.location.href = '/client'
  }

  const accept = async (userId?: string) => {
    setBusy(true)
    try {
      const res = await fetch(`/api/join/${encodeURIComponent(token)}`, { method: 'POST' })
      const j = await res.json()
      if (!res.ok || !j.success) throw new Error(j.error || 'Nie udało się')
      goToCompany(userId ?? j.userId ?? currentUser?.id, j.companyId)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się')
      setBusy(false)
    }
  }

  // Zalogowana osoba z właściwym adresem: przyjmujemy zaproszenie od razu, bez dodatkowego klikania
  useEffect(() => {
    if (info?.status === 'pending' && info.loggedInAs && info.emailMatches && !autoAccepted.current) {
      autoAccepted.current = true
      void accept()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info])

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(prev => ({ ...prev, [k]: e.target.value }))

  const register = async (emailCode?: string) => {
    if (!info?.registerEmail) return
    setFormError(null)
    if (form.password.length < 8) return setFormError('Hasło musi mieć co najmniej 8 znaków')
    if (form.password !== form.confirm) return setFormError('Hasła nie są identyczne')
    setBusy(true)
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          email: info.registerEmail,
          phone: form.phone.trim(),
          password: form.password,
          inviteToken: token,
          emailCode,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (j.needsEmailCode) {
        setCodeStep({ error: res.status === 202 ? null : j.error || null })
        setBusy(false)
        return
      }
      setCodeStep(null)
      if (!res.ok || !j.success) {
        if (j.code === 'email_taken') {
          setMode('login')
          setForm(prev => ({ ...prev, confirm: '' }))
          throw new Error('Na ten adres jest już konto. Wpisz do niego hasło.')
        }
        throw new Error(j.error || 'Nie udało się założyć konta')
      }
      const r = await login(info.registerEmail, form.password)
      if (!r.success) {
        window.location.href = `/login?registered=true&next=${encodeURIComponent(self)}`
        return
      }
      goToCompany(j.user?.id, j.companyId)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nie udało się')
      setBusy(false)
    }
  }

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!info?.registerEmail) return
    setFormError(null)
    setBusy(true)
    const r = await login(info.registerEmail, form.password)
    if (!r.success) {
      setFormError(r.error || 'Nieprawidłowe hasło')
      setBusy(false)
      return
    }
    // Po zalogowaniu ciasteczko sesji już jest, więc przyjęcie zaproszenia przejdzie
    await accept()
  }

  const passwordField = (id: string, label: string, key: 'password' | 'confirm', autoComplete: string) => (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={showPassword ? 'text' : 'password'}
          value={form[key]}
          onChange={set(key)}
          autoComplete={autoComplete}
          minLength={key === 'password' && mode === 'register' ? 8 : undefined}
          required
          className="pr-10"
        />
        {key === 'password' && (
          <button
            type="button"
            onClick={() => setShowPassword(v => !v)}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
            aria-label={showPassword ? 'Ukryj hasło' : 'Pokaż hasło'}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
    </div>
  )

  const emailField = (
    <div className="grid gap-2">
      <Label htmlFor="join-email">E-mail</Label>
      <Input id="join-email" value={info?.registerEmail ?? ''} readOnly className="bg-muted text-muted-foreground" />
    </div>
  )

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4 py-10">
      {/* Poza formularzem: „Potwierdź” w oknie nie może wysłać też formularza dołączania (wysłałby nowy kod) */}
      <EmailCodeDialog
        open={!!codeStep}
        email={info?.registerEmail ?? ''}
        error={codeStep?.error ?? null}
        busy={busy}
        onSubmit={code => void register(code)}
        onResend={() => void register()}
        onClose={() => setCodeStep(null)}
      />
      <Card className="w-full max-w-md">
        {!info && !error ? (
          <CardContent className="flex justify-center p-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </CardContent>
        ) : error ? (
          <>
            <CardHeader>
              <CardTitle>Nie znaleziono zaproszenia</CardTitle>
              <CardDescription>{error}. Poproś właściciela firmy o nowy link.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline">
                <Link href="/login">Przejdź do logowania</Link>
              </Button>
            </CardContent>
          </>
        ) : info ? (
          <>
            <CardHeader>
              <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10">
                <Building2 className="h-5 w-5 text-primary" />
              </div>
              <CardTitle>Dołącz do firmy {info.company}</CardTitle>
              <CardDescription>Rola: {info.role}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {info.status === 'accepted' ? (
                <>
                  <p className="text-sm">To zaproszenie zostało już przyjęte.</p>
                  <Button asChild>
                    <Link href={info.loggedInAs ? '/client' : '/login'}>
                      {info.loggedInAs ? 'Przejdź do firmy' : 'Zaloguj się'}
                    </Link>
                  </Button>
                </>
              ) : info.status !== 'pending' ? (
                <p className="text-sm text-muted-foreground">
                  {info.status === 'expired' ? 'Zaproszenie wygasło.' : 'Zaproszenie zostało anulowane.'} Poproś
                  właściciela firmy o nowe.
                </p>
              ) : info.loggedInAs && info.emailMatches ? (
                <Button onClick={() => void accept()} disabled={busy} className="w-full">
                  {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  {busy ? 'Dołączam do firmy…' : 'Przyjmij zaproszenie'}
                </Button>
              ) : info.loggedInAs ? (
                <>
                  <p className="text-sm">
                    Jesteś zalogowany jako {info.loggedInAs}, a zaproszenie jest dla adresu {info.email}. Wyloguj się,
                    żeby dołączyć na właściwe konto.
                  </p>
                  <Button
                    variant="outline"
                    onClick={() => {
                      logout()
                      window.location.href = self
                    }}
                  >
                    Wyloguj się
                  </Button>
                </>
              ) : mode === 'register' ? (
                <form
                  onSubmit={e => {
                    e.preventDefault()
                    void register()
                  }}
                  className="space-y-4"
                >
                  <p className="text-sm text-muted-foreground">
                    Podaj swoje dane i ustal hasło. Firmy nie trzeba zakładać, od razu trafisz do {info.company}.
                  </p>
                  {formError && (
                    <Alert variant="destructive">
                      <AlertDescription>{formError}</AlertDescription>
                    </Alert>
                  )}
                  <div className="grid gap-2">
                    <Label htmlFor="join-name">Imię i nazwisko</Label>
                    <Input id="join-name" value={form.name} onChange={set('name')} autoComplete="name" required />
                  </div>
                  {emailField}
                  <div className="grid gap-2">
                    <Label htmlFor="join-phone">Telefon (opcjonalnie)</Label>
                    <Input id="join-phone" type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" />
                  </div>
                  {passwordField('join-password', 'Hasło (min. 8 znaków)', 'password', 'new-password')}
                  {passwordField('join-confirm', 'Powtórz hasło', 'confirm', 'new-password')}
                  <Button type="submit" disabled={busy} className="w-full">
                    {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    Dołącz do firmy
                  </Button>
                  <p className="text-center text-sm text-muted-foreground">
                    Masz już konto na ten adres?{' '}
                    <button
                      type="button"
                      className="font-medium text-primary hover:underline"
                      onClick={() => {
                        setFormError(null)
                        setMode('login')
                      }}
                    >
                      Zaloguj się
                    </button>
                  </p>
                </form>
              ) : (
                <form onSubmit={signIn} className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Na ten adres jest już konto. Wpisz hasło, a dołączysz do {info.company}.
                  </p>
                  {formError && (
                    <Alert variant="destructive">
                      <AlertDescription>{formError}</AlertDescription>
                    </Alert>
                  )}
                  {emailField}
                  {passwordField('join-login-password', 'Hasło', 'password', 'current-password')}
                  <Button type="submit" disabled={busy} className="w-full">
                    {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    Zaloguj i dołącz
                  </Button>
                  <p className="text-center text-sm text-muted-foreground">
                    <Link
                      href={`/login?next=${encodeURIComponent(self)}`}
                      className="font-medium text-primary hover:underline"
                    >
                      Nie pamiętam hasła
                    </Link>
                    {!info.hasAccount && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          className="font-medium text-primary hover:underline"
                          onClick={() => {
                            setFormError(null)
                            setMode('register')
                          }}
                        >
                          Nie mam konta
                        </button>
                      </>
                    )}
                  </p>
                </form>
              )}
            </CardContent>
          </>
        ) : null}
      </Card>
    </div>
  )
}
