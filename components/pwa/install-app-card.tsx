'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Bell, CheckCircle2, Download, Share, SquarePlus, Smartphone, MoreVertical } from 'lucide-react'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { detectPlatform, isIosSafari, useInstallPrompt, type Platform } from '@/lib/pwa-install'

/** Karta „Aplikacja na telefon i komputer” w Integracjach. */
export function InstallAppCard() {
  const { canPrompt, installed, install } = useInstallPrompt()
  const [platform, setPlatform] = useState<Platform>('desktop')
  const [iosSafari, setIosSafari] = useState(false)
  const [showSteps, setShowSteps] = useState(false)

  useEffect(() => {
    setPlatform(detectPlatform())
    setIosSafari(isIosSafari())
  }, [])

  const onInstall = async () => {
    if (canPrompt) {
      const r = await install()
      if (r === 'accepted') toast.success('Instalacja rozpoczęta. Ikona MiSKA pojawi się na ekranie.')
      return
    }
    setShowSteps(true)
  }

  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            <Smartphone className="h-8 w-8 text-teal-700" />
            <CardTitle className="text-lg">Aplikacja MiSKA</CardTitle>
          </div>
          {installed ? (
            <Badge className="flex items-center gap-1 bg-green-100 text-green-700">
              <CheckCircle2 className="h-3 w-3 text-green-700" />
              Zainstalowana
            </Badge>
          ) : (
            <Badge className="bg-teal-100 text-teal-800">Za darmo</Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex-1 space-y-3">
        <CardDescription className="text-sm leading-relaxed">
          {installed
            ? 'Aplikacja zainstalowana. Otwierasz ją ikoną MiSKA na ekranie telefonu lub komputera.'
            : 'Zainstaluj MiSKA na telefonie lub komputerze. Otwiera się jednym dotknięciem, w osobnym oknie, bez paska przeglądarki, i może pokazywać powiadomienia o nowych wiadomościach.'}
        </CardDescription>

        {!installed && (showSteps || (platform === 'ios' && !canPrompt)) && (
          <InstallSteps platform={platform} iosSafari={iosSafari} />
        )}

        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Bell className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Powiadomienia push o nowych wiadomościach włączysz w{' '}
            <Link href="/settings/notifications" className="underline underline-offset-2">
              Ustawieniach powiadomień
            </Link>
            {platform === 'ios' ? ' (na iPhonie działają tylko w zainstalowanej aplikacji).' : '.'}
          </span>
        </p>
      </CardContent>
      <CardFooter className="flex gap-2 border-t pt-4">
        {installed ? (
          <Button className="flex-1" variant="outline" disabled>
            <CheckCircle2 className="mr-2 h-4 w-4" />
            Aplikacja zainstalowana
          </Button>
        ) : (
          <Button className="flex-1" onClick={onInstall}>
            <Download className="mr-2 h-4 w-4" />
            Pobierz i zainstaluj aplikację
          </Button>
        )}
      </CardFooter>
    </Card>
  )
}

function InstallSteps({ platform, iosSafari }: { platform: Platform; iosSafari: boolean }) {
  if (platform === 'ios') {
    return (
      <ol className="list-decimal space-y-1.5 rounded-md bg-muted/60 p-3 pl-7 text-sm">
        {!iosSafari && <li>Otwórz tę stronę w przeglądarce <b>Safari</b>.</li>}
        <li>
          Dotknij <Share className="inline h-4 w-4 align-text-bottom" /> <b>Udostępnij</b> na dolnym pasku.
        </li>
        <li>
          Wybierz <SquarePlus className="inline h-4 w-4 align-text-bottom" /> <b>Do ekranu początkowego</b>.
        </li>
        <li>Dotknij <b>Dodaj</b>. Ikona MiSKA pojawi się na ekranie.</li>
      </ol>
    )
  }
  if (platform === 'android') {
    return (
      <ol className="list-decimal space-y-1.5 rounded-md bg-muted/60 p-3 pl-7 text-sm">
        <li>
          Otwórz menu przeglądarki <MoreVertical className="inline h-4 w-4 align-text-bottom" /> (trzy kropki w rogu).
        </li>
        <li>
          Wybierz <b>Zainstaluj aplikację</b> lub <b>Dodaj do ekranu głównego</b>.
        </li>
        <li>Potwierdź <b>Zainstaluj</b>.</li>
        <li className="text-muted-foreground">
          Najlepiej działa w Chrome. Jeśli strona wygląda jak na komputerze, wyłącz w menu opcję „Wersja na komputer”.
        </li>
      </ol>
    )
  }
  return (
    <ol className="list-decimal space-y-1.5 rounded-md bg-muted/60 p-3 pl-7 text-sm">
      <li>
        W Chrome lub Edge kliknij ikonę instalacji <Download className="inline h-4 w-4 align-text-bottom" /> na końcu paska adresu,
        albo otwórz menu i wybierz <b>Zainstaluj MiSKA</b> (w Edge: <b>Aplikacje → Zainstaluj tę witrynę</b>).
      </li>
      <li>Potwierdź <b>Zainstaluj</b>.</li>
      <li className="text-muted-foreground">Firefox i Safari na komputerze: dodaj stronę do zakładek lub Docka.</li>
    </ol>
  )
}
