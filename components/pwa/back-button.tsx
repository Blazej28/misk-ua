'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { canGoBack, useStandalone } from '@/lib/use-standalone'

function useBackTarget(fallback: string | null) {
  const router = useRouter()
  const pathname = usePathname()
  const [hasHistory, setHasHistory] = useState(false)
  useEffect(() => {
    setHasHistory(canGoBack())
  }, [pathname])
  const goBack = () => {
    if (canGoBack()) router.back()
    else if (fallback) router.push(fallback)
  }
  return { hasHistory, goBack, pathname }
}

/** Przycisk „Wstecz” w nagłówku panelu – tylko w zainstalowanej aplikacji. */
export function HeaderBackButton() {
  const standalone = useStandalone()
  const { hasHistory, goBack, pathname } = useBackTarget('/')
  if (!standalone || (pathname === '/' && !hasHistory)) return null
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={goBack}
      title="Wstecz"
      aria-label="Wstecz"
      className="h-9 w-9 rounded-lg text-muted-foreground hover:text-foreground print:hidden"
    >
      <ArrowLeft className="h-[18px] w-[18px]" />
    </Button>
  )
}

// Strony bez menu panelu, na których w aplikacji nie było jak wrócić.
const PUBLIC_PREFIXES = ['/login', '/register', '/welcome', '/o-nas', '/polityka-prywatnosci', '/join', '/f/', '/ksef-auth']

/**
 * Pływający przycisk „Wstecz” na stronach publicznych (logowanie, rejestracja, O nas…),
 * widoczny tylko w zainstalowanej aplikacji. Lewy dolny róg, bo prawy zajmuje czat.
 */
export function PublicBackButton() {
  const standalone = useStandalone()
  const { hasHistory, goBack, pathname } = useBackTarget('/welcome')
  if (!standalone || !pathname) return null
  if (!PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`))) return null
  // Strona startowa bez historii: nie ma dokąd wracać.
  if (pathname === '/welcome' && !hasHistory) return null
  return (
    <button
      type="button"
      onClick={goBack}
      aria-label="Wstecz"
      className="fixed z-50 inline-flex items-center gap-1.5 rounded-full border border-border bg-background/90 px-3.5 py-2 text-sm font-medium text-foreground shadow-md backdrop-blur transition hover:bg-muted print:hidden"
      style={{
        left: 'calc(env(safe-area-inset-left, 0px) + 16px)',
        bottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)',
      }}
    >
      <ArrowLeft className="h-4 w-4" />
      Wstecz
    </button>
  )
}
