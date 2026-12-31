'use client'

import { useState } from 'react'
import { CheckCircle2, Loader2, Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'

/** Link z e-maila: #nowe-haslo=KOD&e=ADRES (lib/auth/email-code-texts.ts → resetLink). */
export function parseResetLink(hash: string): { code: string; email: string } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''))
  const code = (p.get('nowe-haslo') ?? '').replace(/\D/g, '')
  const email = (p.get('e') ?? '').trim()
  return code.length === 6 && email.includes('@') ? { code, email } : null
}

/**
 * „Nie pamiętasz hasła?”: adres e-mail → kod z e-maila + nowe hasło → gotowe (wszystkie inne sesje konta się kończą).
 * POST /api/auth/password-reset.
 */
export function PasswordResetForm({
  initialEmail,
  initialCode,
  notice,
  onDone,
}: {
  initialEmail: string
  /** Kod z linku w e-mailu: formularz od razu na kroku „nowe hasło” z wpisanym kodem */
  initialCode?: string | null
  notice?: string | null
  onDone: (email: string) => void
}) {
  const [step, setStep] = useState<'email' | 'code' | 'done'>(initialCode ? 'code' : 'email')
  const [email, setEmail] = useState(initialEmail)
  const [code, setCode] = useState(initialCode ?? '')
  const [pass, setPass] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const call = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/auth/password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok || !j.success) throw new Error(j.error || 'Coś poszło nie tak. Spróbuj za chwilę.')
    return j
  }

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await call({ email })
      setStep('code')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (pass.length < 8) return setError('Hasło musi mieć co najmniej 8 znaków')
    if (pass !== repeat) return setError('Hasła nie są identyczne')
    setBusy(true)
    try {
      await call({ email, code: code.replace(/\D/g, ''), newPassword: pass })
      setStep('done')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {notice && step === 'email' && (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {step === 'email' && (
        <form onSubmit={sendCode} className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Podaj adres e-mail konta. Wyślemy na niego 6-cyfrowy kod, którym ustawisz nowe hasło.
          </p>
          <div className="space-y-2">
            <Label htmlFor="reset-email">E-mail</Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="reset-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                className="h-11 pl-9"
              />
            </div>
          </div>
          <Button type="submit" disabled={busy || !email.trim()} className="h-11 w-full">
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Wyślij kod
          </Button>
        </form>
      )}

      {step === 'code' && (
        <form onSubmit={save} className="space-y-4">
          {initialCode && code === initialCode ? (
            <p className="text-sm text-muted-foreground">
              Kod z e-maila dla konta <strong className="text-foreground">{email}</strong> jest już wpisany. Podaj nowe
              hasło.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Jeśli konto <strong className="text-foreground">{email}</strong> istnieje, przyszedł na nie kod (ważny 15
              minut). Sprawdź też folder Spam.
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="reset-code">Kod z e-maila</Label>
            <Input
              id="reset-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="h-11 text-center font-mono text-xl tracking-[0.4em]"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="reset-new">Nowe hasło</Label>
            <Input
              id="reset-new"
              type="password"
              autoComplete="new-password"
              value={pass}
              onChange={e => setPass(e.target.value)}
              minLength={8}
              required
              className="h-11"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="reset-repeat">Powtórz nowe hasło</Label>
            <Input
              id="reset-repeat"
              type="password"
              autoComplete="new-password"
              value={repeat}
              onChange={e => setRepeat(e.target.value)}
              minLength={8}
              required
              className="h-11"
            />
          </div>
          <Button type="submit" disabled={busy || code.length !== 6} className="h-11 w-full">
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Ustaw nowe hasło
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full"
            disabled={busy}
            onClick={() => void sendCode()}
          >
            Wyślij kod ponownie
          </Button>
        </form>
      )}

      {step === 'done' && (
        <div className="space-y-4">
          <p className="flex items-start gap-2 text-sm">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            Hasło zostało zmienione. Wszystkie wcześniejsze logowania na to konto zostały zakończone.
          </p>
          <Button className="h-11 w-full" onClick={() => onDone(email)}>
            Zaloguj się
          </Button>
        </div>
      )}
    </div>
  )
}
