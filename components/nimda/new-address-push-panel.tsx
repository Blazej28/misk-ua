'use client'

import { useState } from 'react'
import { BellRing, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { NEW_ADDRESS } from '@/lib/pwa/new-address'

/** Panel superadmina: jednorazowe powiadomienie push z prośbą o przeinstalowanie aplikacji z mojasuperksiegowa.pl. */
export function NewAddressPushPanel() {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  const send = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/nimda/nowy-adres-push', { method: 'POST' })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || 'Błąd')
      const msg = j.configured
        ? `Wysłano na ${j.devices} urządzeń (${j.users} osób).`
        : 'Powiadomienia push nie są skonfigurowane (brak kluczy VAPID) – nic nie wysłano.'
      setResult(msg)
      toast.success(msg)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      setConfirm(false)
    }
  }

  return (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base text-white">
          <BellRing className="h-4 w-4 text-amber-400" /> Przeinstalowanie aplikacji – powiadomienie push
        </CardTitle>
        <CardDescription>
          Wysyła wszystkim osobom z włączonymi powiadomieniami (także w starej aplikacji): „{NEW_ADDRESS.pushTitle}” –{' '}
          {NEW_ADDRESS.pushBody}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        {confirm ? (
          <>
            <Button size="sm" variant="destructive" onClick={send} disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Na pewno? Wyślij do wszystkich
            </Button>
            <Button size="sm" variant="outline" onClick={() => setConfirm(false)} disabled={busy}>
              Anuluj
            </Button>
          </>
        ) : (
          <Button size="sm" onClick={() => setConfirm(true)}>
            Wyślij powiadomienie
          </Button>
        )}
        {result && <span className="text-sm text-zinc-300">{result}</span>}
      </CardContent>
    </Card>
  )
}
