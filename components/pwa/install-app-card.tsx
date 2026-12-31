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
      if (r === 'accepted') toast.success('Встановлення розпочато. Значок MiSK з’явиться на екрані.')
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
            <CardTitle className="text-lg">Застосунок MiSKA</CardTitle>
          </div>
          {installed ? (
            <Badge className="flex items-center gap-1 bg-green-100 text-green-700">
              <CheckCircle2 className="h-3 w-3 text-green-700" />
              Встановлено
            </Badge>
          ) : (
            <Badge className="bg-teal-100 text-teal-800">Безкоштовно</Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex-1 space-y-3">
        <CardDescription className="text-sm leading-relaxed">
          {installed
            ? 'Застосунок встановлено. Відкривайте його значком MiSK на екрані телефона або комп’ютера.'
            : 'Встановіть MiSKA на телефон або комп’ютер. Відкривається одним дотиком в окремому вікні, без панелі браузера, і може показувати сповіщення про нові повідомлення.'}
        </CardDescription>

        {!installed && (
          <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
            Маєте застосунок, встановлений зі старої адреси, і бачите в ньому адресний рядок? Видаліть його та
            встановіть знову тут, з адреси <b>ua.misk.work</b>.
          </p>
        )}

        {!installed && (showSteps || (platform === 'ios' && !canPrompt)) && (
          <InstallSteps platform={platform} iosSafari={iosSafari} />
        )}

        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Bell className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Push-сповіщення про нові повідомлення можна увімкнути в{' '}
            <Link href="/settings/notifications" className="underline underline-offset-2">
              налаштуваннях сповіщень
            </Link>
            {platform === 'ios' ? ' (на iPhone вони працюють лише у встановленому застосунку).' : '.'}
          </span>
        </p>
      </CardContent>
      <CardFooter className="flex gap-2 border-t pt-4">
        {installed ? (
          <Button className="flex-1" variant="outline" disabled>
            <CheckCircle2 className="mr-2 h-4 w-4" />
            Застосунок встановлено
          </Button>
        ) : (
          <Button className="flex-1" onClick={onInstall}>
            <Download className="mr-2 h-4 w-4" />
            Завантажити й встановити застосунок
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
        {!iosSafari && (
          <li>
            Відкрийте цю сторінку в браузері <b>Safari</b>.
          </li>
        )}
        <li>
          Торкніться <Share className="inline h-4 w-4 align-text-bottom" /> <b>Поділитися</b> на нижній панелі.
        </li>
        <li>
          Виберіть <SquarePlus className="inline h-4 w-4 align-text-bottom" /> <b>На початковий екран</b>.
        </li>
        <li>
          Торкніться <b>Додати</b>. Значок MiSK з’явиться на екрані.
        </li>
      </ol>
    )
  }
  if (platform === 'android') {
    return (
      <ol className="list-decimal space-y-1.5 rounded-md bg-muted/60 p-3 pl-7 text-sm">
        <li>
          Відкрийте меню браузера <MoreVertical className="inline h-4 w-4 align-text-bottom" /> (три крапки в кутку).
        </li>
        <li>
          Виберіть <b>Установити додаток</b> або <b>Додати на головний екран</b>.
        </li>
        <li>
          Підтвердьте <b>Установити</b>.
        </li>
        <li className="text-muted-foreground">
          Найкраще працює в Chrome. Якщо сторінка виглядає як на комп’ютері, вимкніть у меню «Версія для ПК».
        </li>
      </ol>
    )
  }
  return (
    <ol className="list-decimal space-y-1.5 rounded-md bg-muted/60 p-3 pl-7 text-sm">
      <li>
        У Chrome або Edge натисніть значок встановлення <Download className="inline h-4 w-4 align-text-bottom" /> в
        кінці адресного рядка, або відкрийте меню й виберіть <b>Установити MiSK</b> (в Edge:{' '}
        <b>Програми → Установити цей сайт як програму</b>).
      </li>
      <li>
        Підтвердьте <b>Установити</b>.
      </li>
      <li className="text-muted-foreground">Firefox і Safari на комп’ютері: додайте сторінку в закладки або в Dock.</li>
    </ol>
  )
}
