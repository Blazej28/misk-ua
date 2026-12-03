'use client'

import { useEffect, useState } from 'react'

let cached: Promise<string | null> | null = null

function load(): Promise<string | null> {
  if (!cached) {
    cached = fetch('/api/ksef/grant-target', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => (typeof d?.pesel === 'string' ? d.pesel : null))
      .catch(() => {
        cached = null
        return null
      })
  }
  return cached
}

/** PESEL do instrukcji nadania uprawnień w KSeF – pobierany po zalogowaniu, nie wbudowany w kod strony. */
export function useGrantPesel(): string | null {
  const [pesel, setPesel] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    load().then(p => {
      if (alive) setPesel(p)
    })
    return () => {
      alive = false
    }
  }, [])
  return pesel
}
