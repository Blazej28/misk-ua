'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { cleanLayouts, EMPTY_LAYOUT, type BoardId, type BoardLayout, type Layouts } from '@/lib/pulpit/core'

const KEY = (userId: string) => `misk-pulpit:${userId}`

/** Układ pulpitu osoby: od razu z przeglądarki, potem z konta (ten sam na telefonie i komputerze). */
export function useBoardLayout(board: BoardId, userId: string) {
  const [all, setAll] = useState<Layouts>({})
  const now = useRef<Layouts>({})
  const touched = useRef(false)

  const show = useCallback(
    (l: Layouts) => {
      now.current = l
      setAll(l)
      try {
        localStorage.setItem(KEY(userId), JSON.stringify(l))
      } catch {}
    },
    [userId],
  )

  useEffect(() => {
    let off = false
    touched.current = false
    try {
      show(cleanLayouts(JSON.parse(localStorage.getItem(KEY(userId)) ?? '{}')))
    } catch {}
    fetch('/api/user/pulpit', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      // Zmiana zrobiona w trakcie wczytywania jest nowsza niż odpowiedź serwera
      .then(d => !off && !touched.current && d?.layout && show(cleanLayouts(d.layout)))
      .catch(() => undefined)
    return () => {
      off = true
    }
  }, [userId, show])

  // Zapisy po kolei: starszy układ nie może nadpisać nowszego
  const queue = useRef(Promise.resolve())
  const save = (next: BoardLayout) => {
    touched.current = true
    show({ ...now.current, [board]: next })
    queue.current = queue.current.then(async () => {
      const r = await fetch('/api/user/pulpit', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ layout: now.current }),
      }).catch(() => null)
      if (!r?.ok) toast.error('Układ pulpitu zapisany tylko na tym urządzeniu')
    })
  }
  return { layout: all[board] ?? EMPTY_LAYOUT, save }
}
