'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { Download } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useInstallPrompt } from '@/lib/pwa-install'
import { NEW_ADDRESS } from '@/lib/pwa/new-address'

const SEEN_KEY = 'miska-nowy-adres-2026-12'

/**
 * Jednorazowy komunikat MiSKI po zalogowaniu: aplikacja ma nowy adres – kto ma ją zainstalowaną,
 * niech odinstaluje starą i zainstaluje ponownie. Pokazuje się raz na urządzeniu (localStorage),
 * gdy na ekranie nie ma innego okna (np. zgody na przetwarzanie danych).
 */
export function NewAddressNotice() {
  const [open, setOpen] = useState(false)
  const { canPrompt, install } = useInstallPrompt()
  const router = useRouter()

  useEffect(() => {
    try {
      if (localStorage.getItem(SEEN_KEY)) return
    } catch {
      return
    }
    let tries = 0
    const t = setInterval(() => {
      tries++
      if (document.querySelector('[role="dialog"]') && tries < 24) return
      clearInterval(t)
      setOpen(true)
    }, 2500)
    return () => clearInterval(t)
  }, [])

  const close = () => {
    try {
      localStorage.setItem(SEEN_KEY, new Date().toISOString())
    } catch {}
    setOpen(false)
  }

  const onInstall = async () => {
    close()
    if (canPrompt) {
      await install()
      return
    }
    router.push('/integrations')
  }

  return (
    <Dialog open={open} onOpenChange={o => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <Image src="/images/miska-avatar.webp" alt="" width={48} height={48} className="rounded-full" />
            <DialogTitle>{NEW_ADDRESS.title}</DialogTitle>
          </div>
          <DialogDescription className="sr-only">{NEW_ADDRESS.title}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm leading-relaxed">
          {NEW_ADDRESS.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          <p>
            {NEW_ADDRESS.linkLabel}{' '}
            <a href={NEW_ADDRESS.url} className="font-medium text-teal-700 underline underline-offset-2">
              {NEW_ADDRESS.url.replace('https://', '')}
            </a>
          </p>
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={close}>
            {NEW_ADDRESS.ok}
          </Button>
          <Button onClick={onInstall}>
            <Download className="mr-2 h-4 w-4" />
            {NEW_ADDRESS.install}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
