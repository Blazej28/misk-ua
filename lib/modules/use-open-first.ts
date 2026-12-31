'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/lib/http/client'

/**
 * Lista modułu, która rośnie latami: najpierw tylko otwarte sprawy (`otwarte=1`), a zakończone dopiero,
 * gdy wybrany filtr ich potrzebuje (`needAll`). Raz wczytana całość zostaje do zmiany firmy.
 */
export function useOpenFirst<T>(path: string, companyId: string | undefined, needAll: boolean) {
  const [state, setState] = useState<{ data: T; all: boolean; companyId: string } | null>(null)
  const [failed, setFailed] = useState('')
  const last = useRef(0)
  const current = state && state.companyId === companyId ? state : null
  const all = needAll || !!current?.all

  const load = useCallback(async () => {
    if (!companyId) return
    const n = ++last.current
    try {
      const data = await api<T>(`${path}?company_id=${encodeURIComponent(companyId)}${all ? '' : '&otwarte=1'}`)
      // Odpowiedź na starsze pytanie (inna firma albo filtr) nie zastępuje nowszej
      if (n !== last.current) return
      setState({ data, all, companyId })
      setFailed('')
    } catch (e) {
      if (n === last.current) setFailed((e as Error).message)
    }
  }, [path, companyId, all])
  useEffect(() => {
    void load()
    return () => {
      last.current++
    }
  }, [load])

  return {
    /** Dane do pokazania; `null`, dopóki nie ma tego, o co prosi filtr. */
    data: current && (current.all || !needAll) ? current.data : null,
    /** Czy są też zakończone (wtedy liczby przy filtrach są pełne). */
    all: !!current?.all,
    failed,
    reload: load,
  }
}
