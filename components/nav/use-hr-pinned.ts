'use client'

import { useCallback, useEffect, useState } from 'react'

const EVENT = 'nav:hr-pinned'
const keyOf = (companyId: string) => `misk_hr_pinned:${companyId}`

/** „Kadry” w głównym menu nowego układu: przypięcie osoby, osobno dla każdej firmy (w tej przeglądarce). */
export function useHrPinned(companyId: string | undefined): [boolean, (on: boolean) => void] {
  const [pinned, setPinned] = useState(false)
  useEffect(() => {
    const read = () => {
      try {
        setPinned(!!companyId && window.localStorage.getItem(keyOf(companyId)) === '1')
      } catch {
        setPinned(false)
      }
    }
    read()
    window.addEventListener(EVENT, read)
    return () => window.removeEventListener(EVENT, read)
  }, [companyId])
  const set = useCallback(
    (on: boolean) => {
      if (!companyId) return
      try {
        if (on) window.localStorage.setItem(keyOf(companyId), '1')
        else window.localStorage.removeItem(keyOf(companyId))
      } catch {
        /* prywatne okno: przypięcie się nie zapamięta */
      }
      window.dispatchEvent(new Event(EVENT))
    },
    [companyId],
  )
  return [pinned, set]
}
