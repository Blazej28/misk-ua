'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Eye } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useApp } from '@/lib/context'
import { isPreviewWriteBlocked } from '@/lib/view-mode'

/**
 * Pasek „Podgląd jako klient” nad treścią panelu i blokada zapisów na czas podglądu.
 * Księgowa widzi aplikację tak, jak widzi ją klient, ale niczego przy tym nie zmienia:
 * zapytania zapisujące dane są wstrzymywane w przeglądarce (serwer i tak sprawdza jej rolę).
 */
export function ClientPreviewBanner() {
  const { clientPreview, setViewMode, activeCompany } = useApp()
  const router = useRouter()

  useEffect(() => {
    if (!clientPreview) return
    const original = window.fetch
    let lastToast = 0
    const guarded: typeof window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
      if (isPreviewWriteBlocked(url, method)) {
        const now = Date.now()
        if (now - lastToast > 1500) {
          lastToast = now
          toast.info('To jest podgląd jako klient', {
            description: 'Zmiany nie są zapisywane. Wróć do panelu księgowej, żeby pracować na danych.',
          })
        }
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'Podgląd jako klient: zmiany nie są zapisywane.' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      return original(input, init)
    }
    window.fetch = guarded
    return () => {
      if (window.fetch === guarded) window.fetch = original
    }
  }, [clientPreview])

  if (!clientPreview) return null

  const exit = () => {
    setViewMode('accountant')
    router.push('/')
  }

  return (
    <div className="sticky top-16 z-30 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-primary/30 bg-primary/10 px-4 py-2.5 text-sm backdrop-blur lg:px-8 print:hidden">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <Eye className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-foreground">
          Podgląd jako klient{activeCompany ? `: ${activeCompany.name}` : ''}
        </p>
        <p className="text-xs text-muted-foreground">
          Tak wygląda aplikacja dla Twojego klienta. To tylko podgląd: zmiany nie są zapisywane.
        </p>
      </div>
      <Button size="sm" variant="default" onClick={exit} className="shrink-0 gap-1.5">
        <ArrowLeft className="h-4 w-4" />
        Wróć do panelu księgowej
      </Button>
    </div>
  )
}
