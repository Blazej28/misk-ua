'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Timer } from 'lucide-react'
import { useApp } from '@/lib/context'
import { autoTickMs } from '@/lib/office/time-core'
import { OFFICE_NONE, useOfficeCompany } from '@/lib/office/use-office-company'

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
 * Widoczny i liczony tylko w Trybie księgowej (w Trybie użytkownika, we własnej firmie, go nie ma – app-header.tsx).
 * Liczy się w każdej firmie, gdzie osoba jest księgową, poza firmą biura (własna księgowość biura się nie liczy;
 * firmę biura wybiera się w Panelu biura). Pokazuje czas dziś i w tym miesiącu przy tej firmie.
 */
export function AutoTimePill() {
  const { activeCompany } = useApp()
  const officeState = useOfficeCompany()
  // Firma biura z wyboru w przeglądarce; czekamy, aż się wczyta, żeby nie liczyć czasu biura
  const officeParam = officeState.loading ? null : officeState.office?.id ?? (officeState.none ? OFFICE_NONE : '')
  const companyId = officeParam === null ? null : activeCompany?.id ?? null
  const [track, setTrack] = useState(false)
  const [shown, setShown] = useState(0)
  const [monthBase, setMonthBase] = useState(0)
  const st = useRef({ company: null as string | null, office: '' as string, track: false, base: 0, pendingMs: 0, lastTick: 0, lastInput: Date.now() })

  // Wysyła uzbierane sekundy dla bieżącej firmy (beacon przy zamykaniu strony)
  const flush = (beacon = false) => {
    const s = st.current
    if (!s.track || !s.company) return
    const secs = Math.floor(s.pendingMs / 1000)
    if (secs <= 0) return
    s.pendingMs -= secs * 1000
    s.base += secs
    const body = JSON.stringify({ company_id: s.company, seconds: Math.min(secs, 180), ...(s.office ? { office: s.office } : {}) })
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
    s.office = officeParam ?? ''
    s.track = false
    s.base = 0
    s.pendingMs = 0
    s.lastTick = Date.now()
    s.lastInput = Date.now()
    setTrack(false)
    if (!companyId) return
    let cancelled = false
    fetch(`${URL}?company_id=${encodeURIComponent(companyId)}${officeParam ? `&office=${encodeURIComponent(officeParam)}` : ''}`)
      .then(r => (r.ok ? r.json() : { track: false }))
      .then((j: { track: boolean; seconds?: number; month_seconds?: number }) => {
        if (cancelled || st.current.company !== companyId) return
        st.current.track = !!j.track
        st.current.base = j.seconds ?? 0
        st.current.lastTick = Date.now()
        setTrack(!!j.track)
        setShown(j.seconds ?? 0)
        setMonthBase((j.month_seconds ?? 0) - (j.seconds ?? 0))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, officeParam])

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
      title={`Ваш час у компанії ${activeCompany?.name ?? ''}: сьогодні ${fmt(shown)}, цього місяця ${fmt(monthBase + shown)}. Рахується сам, зупиняється після 5 хвилин без руху миші. Натисніть: Робочий час і рентабельність`}
      className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 font-mono text-xs font-medium tabular-nums text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200"
    >
      <Timer className="h-3.5 w-3.5" />
      <span>сьогодні {fmt(shown)}</span>
      <span className="hidden opacity-70 sm:inline">· міс. {fmt(monthBase + shown)}</span>
    </Link>
  )
}
