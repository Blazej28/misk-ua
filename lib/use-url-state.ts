'use client'

import { useCallback, useEffect, useState } from 'react'

/**
 * Tekst (wyszukiwanie, filtr) trzymany w adresie strony (`?nazwa=`), żeby „Wstecz”
 * z otwartego dokumentu wracał do listy z tym samym filtrem. Adres zmienia się przez
 * `history.replaceState` – bez nowego wpisu w historii i bez przeładowania.
 */
export function useUrlState(name: string, initial = '') {
  const [value, setValue] = useState(initial)
  // Odczyt po pierwszym renderze (taki sam HTML na serwerze i w przeglądarce)
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get(name)
    if (v !== null) setValue(v)
  }, [name])
  const set = useCallback(
    (v: string) => {
      setValue(v)
      try {
        const url = new URL(window.location.href)
        if (v && v !== initial) url.searchParams.set(name, v)
        else url.searchParams.delete(name)
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
      } catch {}
    },
    [name, initial],
  )
  return [value, set] as const
}
