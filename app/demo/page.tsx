'use client'

import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { Loader2, ShieldCheck } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useAuth } from '@/lib/auth'
import { DEMO_INFO, DEMO_TTL_DAYS, type DemoKind } from '@/lib/demo/kinds'
import { DemoKindPicker, enterDemoCompany } from '@/components/demo/demo-kind-picker'

export default function DemoPage() {
  const { currentUser, login, isLoading } = useAuth()
  const [kind, setKind] = useState<DemoKind | null>(null)
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', companyName: '' })
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [emailTaken, setEmailTaken] = useState(false)
  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }))

  const loggedDemo = !isLoading && !!currentUser?.is_demo

  const start = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setEmailTaken(false)
    if (!kind) return setError('Wybierz, które demo chcesz zobaczyć.')
    setBusy(true)
    try {
      const r = await fetch('/api/demo/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, kind, consent }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || !j.success) {
        setEmailTaken(j.code === 'email_taken')
        setError(j.error ?? 'Nie udało się uruchomić demo')
        setBusy(false)
        return
      }
      // Logowanie tym samym hasłem: zapisuje sesję w aplikacji tak jak zwykłe logowanie
      await login(form.email, form.password, '30d')
      enterDemoCompany(j.user.id, j.companyId)
    } catch {
      setError('Brak połączenia. Spróbuj ponownie.')
      setBusy(false)
    }
  }

  const addDemo = async () => {
    if (!kind || !currentUser) return
    setBusy(true)
    setError(null)
    const r = await fetch('/api/demo/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind }) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.companyId) {
      setError(j.error ?? 'Nie udało się przygotować demo')
      setBusy(false)
      return
    }
    enterDemoCompany(currentUser.id, j.companyId)
  }

  return (
    <div className="min-h-screen bg-background px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-5xl space-y-8">
        <header className="flex flex-col items-center gap-3 text-center">
          <Link href="/" className="relative h-14 w-14 overflow-hidden rounded-lg">
            <Image src="/images/logo.png" alt="MiSKA" fill className="object-cover" />
          </Link>
          <h1 className="text-3xl font-bold tracking-tight">Wypróbuj MiSKA na przykładowej firmie</h1>
          <p className="max-w-2xl text-muted-foreground">
            Wybierz branżę, a przygotujemy dla Ciebie firmę demo z fakturami, wyciągiem z banku, magazynem, ofertami i pracownikami.
            Wchodzisz jako właściciel i możesz wszystko klikać. Dane są fikcyjne i nic nie jest wysyłane naprawdę.
          </p>
        </header>

        <section className="space-y-3">
          <h2 className="font-semibold">1. Wybierz demo</h2>
          <DemoKindPicker value={kind} onChange={setKind} disabled={busy} />
        </section>

        {loggedDemo ? (
          <Card>
            <CardContent className="space-y-4 pt-6">
              <p className="text-sm">
                Jesteś zalogowany na koncie demo jako <b>{currentUser!.name}</b>. Wybierz demo powyżej, żeby je dodać do swojego konta.
              </p>
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <div className="flex flex-wrap gap-2">
                <Button onClick={addDemo} disabled={!kind || busy}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {kind ? `Otwórz demo: ${DEMO_INFO[kind].title}` : 'Wybierz demo'}
                </Button>
                <Button variant="outline" asChild>
                  <Link href="/client">Wróć do programu</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="pt-6">
              <form onSubmit={start} className="space-y-4">
                <h2 className="font-semibold">2. Zostaw kontakt i wejdź</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="d-name">Imię i nazwisko</Label>
                    <Input id="d-name" value={form.name} onChange={e => set('name', e.target.value)} autoComplete="name" required />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="d-company">Nazwa Twojej firmy (opcjonalnie)</Label>
                    <Input id="d-company" value={form.companyName} onChange={e => set('companyName', e.target.value)} autoComplete="organization" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="d-email">E-mail</Label>
                    <Input id="d-email" type="email" value={form.email} onChange={e => set('email', e.target.value)} autoComplete="email" required />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="d-phone">Telefon</Label>
                    <Input id="d-phone" type="tel" value={form.phone} onChange={e => set('phone', e.target.value)} autoComplete="tel" placeholder="600 100 200" required />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="d-pass">Hasło do konta demo (min. 8 znaków)</Label>
                    <Input id="d-pass" type="password" value={form.password} onChange={e => set('password', e.target.value)} autoComplete="new-password" minLength={8} required />
                    <p className="text-xs text-muted-foreground">Tym e-mailem i hasłem wrócisz do demo przez zwykłe logowanie.</p>
                  </div>
                </div>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={consent} onChange={e => setConsent(e.target.checked)} required />
                  <span>
                    Zgadzam się na kontakt telefoniczny i mailowy w sprawie programu MiSKA. Szczegóły w{' '}
                    <Link href="/polityka-prywatnosci" className="text-primary underline" target="_blank">
                      polityce prywatności
                    </Link>
                    .
                  </span>
                </label>
                {error && (
                  <Alert variant="destructive">
                    <AlertDescription>
                      {error}{' '}
                      {emailTaken && (
                        <Link href="/login?next=/demo" className="underline">
                          Zaloguj się
                        </Link>
                      )}
                    </AlertDescription>
                  </Alert>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" size="lg" disabled={busy || !kind}>
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {busy ? 'Przygotowujemy firmę demo…' : kind ? `Wejdź do demo: ${DEMO_INFO[kind].title}` : 'Wybierz demo powyżej'}
                  </Button>
                  <span className="text-sm text-muted-foreground">
                    Masz już konto?{' '}
                    <Link href="/login" className="text-primary hover:underline">
                      Zaloguj się
                    </Link>
                  </span>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        <p className="flex items-start justify-center gap-2 text-center text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          Demo jest oddzielone od prawdziwych firm: e-maile, SMS-y, WhatsApp i KSeF są wyłączone. Firma demo jest kasowana po {DEMO_TTL_DAYS} dniach bez
          logowania, a w każdej chwili możesz zacząć od nowa.
        </p>
      </div>
    </div>
  )
}
