'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, KeyRound, Loader2, LogOut } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { TwoFactorCard } from '@/components/auth/two-factor-card'
import { PasskeysCard } from '@/components/auth/passkeys-card'

/** Zmiana własnego hasła (np. tymczasowego, nadanego przez administratora). */
export default function ChangePasswordPage() {
  const router = useRouter()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)

  // „Wyloguj inne urządzenia”: wszystkie inne sesje tego konta kończą się od razu, to urządzenie zostaje zalogowane
  const logoutOthers = async () => {
    setLoggingOut(true)
    try {
      const res = await fetch('/api/auth/logout-others', { method: 'POST' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.success) throw new Error(j.error || 'Nie udało się wylogować innych urządzeń')
      toast.success('Wylogowano wszystkie inne urządzenia')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Nie udało się wylogować innych urządzeń')
    } finally {
      setLoggingOut(false)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (next.length < 8) return setError('Nowe hasło musi mieć co najmniej 8 znaków')
    if (next !== repeat) return setError('Nowe hasła nie są identyczne')
    setBusy(true)
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.success) throw new Error(j.error || 'Nie udało się zmienić hasła')
      toast.success('Hasło zostało zmienione. Inne urządzenia zostały wylogowane.')
      setCurrent('')
      setNext('')
      setRepeat('')
      // Po udanej zmianie wracamy do Ustawień (komunikat zostaje na ekranie).
      router.replace('/settings')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić hasła')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex-1 space-y-6 p-4 sm:p-6">
      <Link
        href="/settings"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Ustawienia
      </Link>
      <Card className="max-w-md">
        <CardHeader>
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10">
            <KeyRound className="h-5 w-5 text-primary" />
          </div>
          <CardTitle>Zmiana hasła</CardTitle>
          <CardDescription>Wpisz obecne hasło, a potem nowe (co najmniej 8 znaków).</CardDescription>
        </CardHeader>
        <CardContent>
          {error && (
            <Alert variant="destructive" className="mb-4">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="current-password">Obecne hasło</Label>
              <Input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={e => setCurrent(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-password">Nowe hasło</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={e => setNext(e.target.value)}
                minLength={8}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="repeat-password">Powtórz nowe hasło</Label>
              <Input
                id="repeat-password"
                type="password"
                autoComplete="new-password"
                value={repeat}
                onChange={e => setRepeat(e.target.value)}
                minLength={8}
                required
              />
            </div>
            <Button type="submit" disabled={busy} className="w-full">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Zmień hasło
            </Button>
          </form>
        </CardContent>
      </Card>
      <TwoFactorCard />

      <PasskeysCard />
      <Card className="max-w-md">
        <CardHeader>
          <CardTitle className="text-base">Inne urządzenia</CardTitle>
          <CardDescription>
            Zgubiony telefon albo logowanie na cudzym komputerze? Wyloguj konto wszędzie poza tym urządzeniem. Zmiana
            hasła robi to samo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" variant="outline" onClick={logoutOthers} disabled={loggingOut} className="w-full">
            {loggingOut ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogOut className="mr-2 h-4 w-4" />}
            Wyloguj inne urządzenia
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
