'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Timer } from 'lucide-react'
import { useApp } from '@/lib/context'
import { autoTickMs } from '@/lib/office/time-core'

const TICK_MS = 5_000
const SEND_MS = 60_000
const URL = '/api/office/time/auto'

function fmt(sec: number) {
  const m = Math.floor(sec / 60)
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

/**
 * Czas pracy księgowej przy kliencie, liczony sam: od przełączenia na firmę klienta (u góry),
 * gdy karta programu jest widoczna i był ruch myszy / klawiatury w ostatnich 5 minutach.
 * Własna firma biura (gdzie osoba jest Właścicielem) się nie liczy. Pokazuje dzisiejszy czas przy kliencie.
 */
export function AutoTimePill() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id ?? null
  const [track, setTrack] = useState(false)
  const [shown, setShown] = useState(0)
  const st = useRef({ company: null as string | null, track: false, base: 0, pendingMs: 0, lastTick: 0, lastInput: Date.now() })

  // Wysyła uzbierane sekundy dla bieżącej firmy (beacon przy zamykaniu strony)
  const flush = (beacon = false) => {
    const s = st.current
    if (!s.track || !s.company) return
    const secs = Math.floor(s.pendingMs / 1000)
    if (secs <= 0) return
    s.pendingMs -= secs * 1000
    s.base += secs
    const body = JSON.stringify({ company_id: s.company, seconds: Math.min(secs, 180) })
    if (beacon && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(URL, new Blob([body], { type: 'application/json' }))
      return
    }
    fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {})
  }

  // Zmiana firmy: zapisujemy czas poprzedniej i sprawdzamy, czy nowa jest klientem
  useEffect(() => {
    flush()
    const s = st.current
    s.company = companyId
    s.track = false
    s.base = 0
    s.pendingMs = 0
    s.lastTick = Date.now()
    s.lastInput = Date.now()
    setTrack(false)
    if (!companyId) return
    let cancelled = false
    fetch(`${URL}?company_id=${encodeURIComponent(companyId)}`)
      .then(r => (r.ok ? r.json() : { track: false }))
      .then((j: { track: boolean; seconds?: number }) => {
        if (cancelled || st.current.company !== companyId) return
        st.current.track = !!j.track
        st.current.base = j.seconds ?? 0
        st.current.lastTick = Date.now()
        setTrack(!!j.track)
        setShown(j.seconds ?? 0)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId])

  useEffect(() => {
    const input = () => {
      st.current.lastInput = Date.now()
    }
    const events = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const
    events.forEach(e => window.addEventListener(e, input, { passive: true, capture: true }))
    const tick = () => {
      const s = st.current
      const now = Date.now()
      const ms = autoTickMs(s.lastTick, now, s.lastInput, document.visibilityState === 'visible')
      s.lastTick = now
      if (!s.track) return
      s.pendingMs += ms
      setShown(s.base + Math.floor(s.pendingMs / 1000))
    }
    const onHide = () => {
      tick()
      if (document.visibilityState === 'hidden') flush(true)
    }
    const onLeave = () => {
      tick()
      flush(true)
    }
    const t1 = window.setInterval(tick, TICK_MS)
    const t2 = window.setInterval(() => flush(), SEND_MS)
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onLeave)
    return () => {
      events.forEach(e => window.removeEventListener(e, input, { capture: true }))
      window.clearInterval(t1)
      window.clearInterval(t2)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onLeave)
      flush()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!track) return null
  return (
    <Link
      href="/companies/czas-pracy"
      title={`Twój czas dziś przy kliencie ${activeCompany?.name ?? ''} – liczy się sam, staje po 5 minutach bez ruchu myszy`}
      className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 font-mono text-xs font-medium tabular-nums text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200"
    >
      <Timer className="h-3.5 w-3.5" />
      {fmt(shown)}
    </Link>
  )
}
