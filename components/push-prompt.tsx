'use client'

import { useEffect, useState } from 'react'
import { BellRing, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { enablePush, pushState, type PushState } from '@/lib/push/client'

const DISMISS_KEY = 'miska-push-prompt-dismissed'

/** Pasek „Włącz powiadomienia”: dymki o nowych wiadomościach i licznik na ikonie, także przy zamkniętym oknie. */
export function PushPrompt() {
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [hidden, setHidden] = useState(true)

  useEffect(() => {
    try {
      setHidden(localStorage.getItem(DISMISS_KEY) === '1')
    } catch {
      setHidden(false)
    }
    pushState().then(setState).catch(() => setState('unsupported'))
  }, [])

  if (hidden || !state || state === 'on' || state === 'unsupported') return null

  const dismiss = () => {
    setHidden(true)
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      // bez pamięci przeglądarki – ukryte do odświeżenia
    }
  }

  const turnOn = async () => {
    setBusy(true)
    try {
      const s = await enablePush()
      setState(s)
      if (s === 'on') toast.success('Powiadomienia włączone', { description: 'Nowe wiadomości pokażą się w dymku i jako licznik na ikonie aplikacji.' })
      else if (s === 'denied') toast.error('Przeglądarka zablokowała powiadomienia')
    } catch (e) {
      toast.error((e as Error).message || 'Nie udało się włączyć powiadomień')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4 sm:flex-row sm:items-center">
      <BellRing className="hidden h-5 w-5 shrink-0 text-primary sm:block" />
      <div className="flex-1 text-sm">
        {state === 'denied' ? (
          <>
            <p className="font-medium">Powiadomienia są zablokowane w przeglądarce</p>
            <p className="text-muted-foreground">
              Kliknij kłódkę obok adresu strony (albo ⋯ › Informacje o aplikacji w oknie MiSKI), ustaw „Powiadomienia: Zezwalaj” i odśwież stronę.
            </p>
          </>
        ) : (
          <>
            <p className="font-medium">Dostawaj powiadomienia o nowych wiadomościach</p>
            <p className="text-muted-foreground">
              Jak w WhatsApp: dymek na ekranie i licznik nieprzeczytanych na ikonie MiSKI w pasku zadań, nawet gdy okno jest zamknięte.
            </p>
          </>
        )}
      </div>
      <div className="flex items-center gap-2">
        {state !== 'denied' && (
          <Button size="sm" onClick={turnOn} disabled={busy}>
            {busy ? 'Włączam…' : 'Włącz powiadomienia'}
          </Button>
        )}
        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={dismiss} aria-label="Ukryj">
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
