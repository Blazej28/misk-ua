'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Timer } from 'lucide-react'
import { useApp } from '@/lib/context'
import {
  AutoTimeTracker,
  memoryStorage,
  type BatchReply,
  type SegmentBatch,
  type StorageLike,
  type Totals,
} from '@/lib/office/auto-time-tracker'
import { OFFICE_NONE, useOfficeCompany } from '@/lib/office/use-office-company'

const TICK_MS = 5_000
const SEND_MS = 60_000
const URL = '/api/office/time/auto'
/** Tyle sekund bez potwierdzenia to zwykłe czekanie na najbliższą wysyłkę. */
const PENDING_NORMAL = 130

function fmt(sec: number) {
  const m = Math.floor(sec / 60)
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

function browserStorage(): StorageLike {
  try {
    const s = window.localStorage
    s.setItem('misk_czas_test', '1')
    s.removeItem('misk_czas_test')
    return s
  } catch {
    return memoryStorage()
  }
}

async function send(batch: SegmentBatch): Promise<BatchReply> {
  const r = await fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(batch),
    keepalive: true,
  })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}

const beacon = (batch: SegmentBatch) =>
  typeof navigator.sendBeacon === 'function' &&
  navigator.sendBeacon(URL, new Blob([JSON.stringify(batch)], { type: 'application/json' }))

type View = ReturnType<AutoTimeTracker['view']>

/**
 * Czas pracy księgowej przy kliencie, liczony sam: od przełączenia na firmę klienta (u góry),
 * gdy karta programu jest widoczna i był ruch myszy / klawiatury w ostatnich 5 minutach.
 * Widoczny i liczony tylko w Trybie księgowej (w Trybie użytkownika, we własnej firmie, go nie ma – app-header.tsx).
 * Liczy się w każdej firmie, gdzie osoba jest księgową, poza firmą biura (własna księgowość biura się nie liczy;
 * firmę biura wybiera się w Panelu biura). Pokazuje czas dziś i w tym miesiącu przy tej firmie.
 * Zasady zapisu (nic nie ginie bez sieci, nic nie dubluje się przy ponowieniu): lib/office/auto-time-tracker.ts.
 */
export function AutoTimePill() {
  const { activeCompany, currentUser } = useApp()
  const officeState = useOfficeCompany()
  // Firma biura z wyboru w przeglądarce; czekamy, aż się wczyta, żeby nie liczyć czasu biura
  const officeParam = officeState.loading ? null : (officeState.office?.id ?? (officeState.none ? OFFICE_NONE : ''))
  const companyId = officeParam === null ? null : (activeCompany?.id ?? null)
  const userId = currentUser?.id ?? null
  const [view, setView] = useState<View | null>(null)
  const tracker = useRef<AutoTimeTracker | null>(null)

  useEffect(() => {
    if (!userId) return
    const t = new AutoTimeTracker({
      userId,
      tab: crypto.randomUUID(),
      storage: browserStorage(),
      now: Date.now,
      uuid: () => crypto.randomUUID(),
      send,
      beacon,
    })
    tracker.current = t
    const show = () => setView(t.view())
    const input = () => t.input()
    const events = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const
    events.forEach(e => window.addEventListener(e, input, { passive: true, capture: true }))
    const tick = () => {
      t.tick(document.visibilityState === 'visible')
      show()
    }
    const flush = () => void t.flush().then(show)
    // Karta właśnie się chowa: czas do tej chwili jeszcze był widoczny
    const leave = () => {
      t.tick(true)
      t.leave()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') leave()
      else {
        t.tick(false)
        flush()
      }
    }
    const t1 = window.setInterval(tick, TICK_MS)
    const t2 = window.setInterval(flush, SEND_MS)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', leave)
    window.addEventListener('online', flush)
    return () => {
      events.forEach(e => window.removeEventListener(e, input, { capture: true }))
      window.clearInterval(t1)
      window.clearInterval(t2)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('online', flush)
      if (document.visibilityState === 'visible') t.tick(true)
      t.leave()
      tracker.current = null
    }
  }, [userId])

  // Zmiana firmy: zapisujemy czas poprzedniej i sprawdzamy, czy nowa jest klientem
  useEffect(() => {
    const t = tracker.current
    if (!t) return
    if (document.visibilityState === 'visible') t.tick(true)
    t.setContext(companyId, officeParam ?? '')
    setView(null)
    void t.flush()
    if (!companyId) return
    let cancelled = false
    let retry: number | undefined
    const load = () =>
      fetch(
        `${URL}?company_id=${encodeURIComponent(companyId)}${officeParam ? `&office=${encodeURIComponent(officeParam)}` : ''}`,
      )
        .then(r => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`)
          return r.json()
        })
        .then((j: { track: boolean } & Totals) => {
          if (cancelled) return
          t.setServerState(!!j.track, j.track ? j : null)
          setView(t.view())
        })
        .catch(() => {
          if (cancelled) return
          t.markStale()
          setView(t.view())
          retry = window.setTimeout(load, SEND_MS)
        })
    void load()
    return () => {
      cancelled = true
      window.clearTimeout(retry)
    }
  }, [companyId, officeParam, userId])

  if (!view || view.track === false || (view.track === null && !view.stale)) return null
  const waiting = view.stale || view.pending > PENDING_NORMAL
  const name = activeCompany?.name ?? ''
  const title = waiting
    ? `Brak potwierdzenia zapisu czasu przy firmie ${name}. ${fmt(view.pending)} czeka w tej przeglądarce i wyśle się samo, gdy wróci połączenie.`
    : `Twój czas przy firmie ${name}: dziś ${fmt(view.today)}, w tym miesiącu ${fmt(view.month)}. Liczy się sam, staje po 5 minutach bez ruchu myszy. Kliknij: Czas pracy i rentowność`
  return (
    <Link
      href="/companies/czas-pracy"
      title={title}
      aria-label={title}
      className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 font-mono text-xs font-medium tabular-nums ${
        waiting
          ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
          : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200'
      }`}
    >
      <Timer className="h-3.5 w-3.5" />
      {view.known ? (
        <>
          <span>
            <span className="max-sm:hidden">dziś </span>
            {fmt(view.today)}
          </span>
          <span className="hidden opacity-70 sm:inline">· mies. {fmt(view.month)}</span>
        </>
      ) : (
        <span>
          <span className="max-sm:hidden">niezapisane </span>
          {fmt(view.pending)}
        </span>
      )}
      {waiting && view.known && <span className="hidden sm:inline">· niezapisane {fmt(view.pending)}</span>}
    </Link>
  )
}
