'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { canGoBack, useStandalone } from '@/lib/use-standalone'
import { canGoBackInApp, goBackInApp } from '@/lib/nav-back'

function useBackTarget(fallback: string | null) {
  const router = useRouter()
  const pathname = usePathname()
  const [hasHistory, setHasHistory] = useState(false)
  useEffect(() => {
    setHasHistory(canGoBackInApp())
  }, [pathname])
  const goBack = () => {
    // Cofamy tylko na stronę tej aplikacji; inaczej adres zapasowy (lib/nav-back.ts)
    goBackInApp(fallback, router.push)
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
const PUBLIC_PREFIXES = [
  '/login',
  '/register',
  '/start',
  '/welcome',
  '/o-nas',
  '/polityka-prywatnosci',
  '/regulamin',
  '/umowa-powierzenia',
  '/join',
  '/zaloz-firme',
  '/f/',
  '/ksef-auth',
  '/ksef/auth/',
  '/podpis/',
]

const isPublic = (path: string) =>
  PUBLIC_PREFIXES.some(p => path === p || path.startsWith(p.endsWith('/') ? p : `${p}/`))

/**
 * Pływający przycisk „Wstecz” na stronach publicznych (logowanie, rejestracja, O nas…),
 * widoczny tylko w zainstalowanej aplikacji. Lewy dolny róg, bo prawy zajmuje czat.
 * Cofa na poprzednią stronę publiczną (np. z logowania na „O nas”). Gdy jej nie było
 * (wejście z linku, po wylogowaniu z panelu), prowadzi na stronę główną /welcome,
 * żeby nie wracać do panelu, który i tak odeśle do logowania.
 */
export function PublicBackButton() {
  const standalone = useStandalone()
  const router = useRouter()
  const pathname = usePathname()
  const [prev, setPrev] = useState<string | null>(null)
  const last = useRef<string | null>(null)
  useEffect(() => {
    if (last.current && last.current !== pathname) setPrev(last.current)
    last.current = pathname
  }, [pathname])
  if (!standalone || !pathname || !isPublic(pathname)) return null
  const prevPublic = !!prev && isPublic(prev)
  // Strona startowa: wracamy tylko na inną stronę publiczną, inaczej nie ma dokąd.
  if (pathname === '/welcome' && !prevPublic) return null
  const goBack = () => (prevPublic && canGoBack() ? router.back() : router.push('/welcome'))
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
