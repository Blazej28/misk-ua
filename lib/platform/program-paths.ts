'use client'

import { usePathname } from 'next/navigation'

/**
 * Ekrany obsługi programu działają w dwóch miejscach: w jasnym panelu firmy „MiSK” (/misk/…) i w panelu
 * superadmina (/nimda/…). Linki między nimi zostają w tym miejscu, w którym jest użytkownik.
 */
export function useProgramPaths() {
  const inMisk = (usePathname() ?? '').startsWith('/misk')
  return {
    inMisk,
    href: (nimdaPath: string) =>
      !inMisk ? nimdaPath : nimdaPath === '/nimda' ? '/misk/obsluga' : nimdaPath.replace(/^\/nimda(?=\/)/, '/misk'),
  }
}
