'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, BellRing, Mail, Moon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { enablePush, pushOptedOut, pushState, turnOffPush, type PushState } from '@/lib/push/client'
import { playNotificationSound, setSoundEnabled, soundEnabled } from '@/lib/notification-sound'
import { InfoTip } from '@/components/personal/info-tip'

/**
 * Ustawienia › Powiadomienia: dymki o nowych wiadomościach i licznik na ikonie aplikacji.
 * Domyślnie włączone; wybór dotyczy tego urządzenia (komputera / telefonu).
 */
export default function NotificationSettingsPage() {
  const [state, setState] = useState<PushState | null>(null)
  const [optedOut, setOptedOut] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sound, setSound] = useState(true)
  useEffect(() => setSound(soundEnabled()), [])
  const [quiet, setQuiet] = useState<boolean | null>(null)
  const [brief, setBrief] = useState<{ enabled: boolean; hour: number } | null>(null)
  const [quietBusy, setQuietBusy] = useState(false)

  useEffect(() => {
    fetch('/api/push/quiet')
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (!j) return
        setQuiet(j.quiet === true)
        setBrief(j.brief ?? null)
      })
      .catch(() => {})
  }, [])

  const toggleQuiet = async (want: boolean) => {
    setQuietBusy(true)
    try {
      const r = await fetch('/api/push/quiet', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quiet: want }),
      })
      const j = await r.json().catch(() => null)
      if (!r.ok) throw new Error(j?.error || 'Nie udało się zapisać ustawienia')
      setQuiet(want)
      toast.success(want ? 'Tryb spokojny włączony – dymki tylko o pilnych sprawach' : 'Tryb spokojny wyłączony')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setQuietBusy(false)
    }
  }

  useEffect(() => {
    setOptedOut(pushOptedOut())
    pushState()
      .then(setState)
      .catch(() => setState('unsupported'))
  }, [])

  const on = state === 'on'

  const toggle = async (want: boolean) => {
    setBusy(true)
    try {
      if (want) {
        const s = await enablePush()
        setState(s)
        setOptedOut(false)
        if (s === 'on') toast.success('Powiadomienia włączone na tym urządzeniu')
        else if (s === 'denied') toast.error('Przeglądarka blokuje powiadomienia – zobacz wskazówkę poniżej')
      } else {
        await turnOffPush()
        setState('off')
        setOptedOut(true)
        toast.success('Powiadomienia wyłączone na tym urządzeniu')
      }
    } catch (e) {
      toast.error((e as Error).message || 'Nie udało się zmienić ustawienia')
    } finally {
      setBusy(false)
    }
  }

  const test = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/push/test', { method: 'POST' })
      const j = await r.json().catch(() => null)
      if (r.ok) toast.success('Wysłano próbne powiadomienie – za chwilę pojawi się dymek')
      else toast.error(j?.error || 'Nie udało się wysłać próbnego powiadomienia')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex-1 space-y-6 p-4 sm:p-6">
      <div>
        <Link
          href="/settings"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Ustawienia
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <BellRing className="h-6 w-6 text-primary" /> Powiadomienia
          <InfoTip icon="help" label="Co tu widać?">
            Twoje osobiste ustawienie, osobno na każdym komputerze i telefonie.
          </InfoTip>
        </h1>
      </div>

      <section id="wiadomosci" className="scroll-mt-20 space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Mail className="h-5 w-5" /> Wiadomości
        </h2>
        <Card>
          <CardContent className="space-y-4 p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-medium">Powiadomienia o nowych wiadomościach</p>
                <p className="text-sm text-muted-foreground">
                  Jak w WhatsApp: dymek na ekranie i licznik nieprzeczytanych na ikonie MiSKi w pasku zadań lub na
                  ekranie telefonu.
                </p>
              </div>
              <Switch
                checked={on}
                disabled={busy || !state || state === 'unsupported' || state === 'denied'}
                onCheckedChange={toggle}
                aria-label="Powiadomienia o nowych wiadomościach"
              />
            </div>

            {state === 'off' && !optedOut && (
              <p className="rounded-lg bg-muted p-3 text-sm">
                Powiadomienia są włączone domyślnie. Przeglądarka musi jeszcze raz zapytać o zgodę: włącz przełącznik i
                kliknij <b>Zezwalaj</b>.
              </p>
            )}
            {state === 'denied' && (
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                Przeglądarka blokuje powiadomienia dla MiSKi. Kliknij kłódkę obok adresu strony (w oknie aplikacji: ⋯ ›
                Informacje o aplikacji), ustaw <b>Powiadomienia: Zezwalaj</b> i odśwież stronę.
              </p>
            )}
            {state === 'unsupported' && (
              <p className="rounded-lg bg-muted p-3 text-sm">
                Ta przeglądarka nie obsługuje powiadomień. Na iPhonie dodaj MiSKę do ekranu początkowego (Udostępnij ›
                Do ekranu początkowego) i otwórz ją z ikony.
              </p>
            )}
            {on && (
              <Button variant="outline" size="sm" onClick={test} disabled={busy}>
                Wyślij próbne powiadomienie
              </Button>
            )}

            <div className="flex items-start justify-between gap-4 border-t pt-4">
              <div>
                <p className="font-medium">Dźwięk powiadomienia</p>
                <p className="text-sm text-muted-foreground">
                  Krótki sygnał, gdy w otwartej aplikacji pojawi się nowa wiadomość albo dokument do podpisu.
                </p>
                <Button variant="link" size="sm" className="h-auto px-0" onClick={() => playNotificationSound(true)}>
                  Odtwórz próbnie
                </Button>
              </div>
              <Switch
                checked={sound}
                onCheckedChange={v => {
                  setSound(v)
                  setSoundEnabled(v)
                  if (v) playNotificationSound(true)
                }}
                aria-label="Dźwięk powiadomienia"
              />
            </div>
          </CardContent>
        </Card>
      </section>

      <section id="tryb-spokojny" className="scroll-mt-20 space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Moon className="h-5 w-5" /> Tryb spokojny
        </h2>
        <Card>
          <CardContent className="space-y-4 p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-medium">Dymki tylko o pilnych sprawach</p>
                <p className="text-sm text-muted-foreground">
                  Na telefon i komputer przyjdą tylko terminy, prośby o podpis i zatwierdzenie, alerty bezpieczeństwa,
                  Twoje przypomnienia i poranny brief. Reszta czeka spokojnie w aplikacji: w dzwonku i w Wiadomościach.
                  Dotyczy wszystkich Twoich urządzeń.
                </p>
              </div>
              <Switch
                checked={quiet === true}
                disabled={quiet === null || quietBusy}
                onCheckedChange={toggleQuiet}
                aria-label="Tryb spokojny"
              />
            </div>
            {quiet && brief && (
              <p className="rounded-lg bg-muted p-3 text-sm">
                {brief.enabled ? (
                  <>
                    Codzienne podsumowanie: poranny brief MiSKi w dni robocze o <b>{brief.hour}:00</b>.
                  </>
                ) : (
                  <>
                    Chcesz jedno podsumowanie dziennie? Napisz do MiSKi: <b>„włącz poranny brief o 8”</b> – w dni
                    robocze dostaniesz krótki plan dnia i to, co wymaga uwagi.
                  </>
                )}
              </p>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
