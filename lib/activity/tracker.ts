'use client'

import { normalizeActivityPath, normalizeTabLabel } from './path'

/**
 * Licznik aktywności w przeglądarce: ile razy ktoś wszedł na panel/zakładkę
 * i ile czasu tam spędził. Liczy się tylko czas, gdy karta jest widoczna
 * i użytkownik coś robił w ostatnich 5 minutach. Sumy wysyłamy co minutę
 * i przy zamknięciu strony do /api/activity (superadmina serwer pomija).
 */

const IDLE_MS = 5 * 60_000
const TICK_MS = 15_000
const SEND_MS = 60_000
const MAX_DELTA_MS = 60_000

interface Row {
  company_id: string | null
  path: string
  tab: string
  visits: number
  seconds: number
}

let enabled = false
let path: string | null = null
let companyId: string | null = null
let tab = ''
let lastTick = 0
let lastInput = 0
let carryMs = 0
const pending = new Map<string, Row>()
let timers: number[] = []

const keyOf = () => `${companyId ?? ''}|${path}|${tab}`

function row(): Row | null {
  if (!path) return null
  const k = keyOf()
  let r = pending.get(k)
  if (!r) {
    r = { company_id: companyId, path, tab, visits: 0, seconds: 0 }
    pending.set(k, r)
  }
  return r
}

function tick() {
  const now = Date.now()
  const delta = Math.min(now - lastTick, MAX_DELTA_MS)
  lastTick = now
  if (!enabled || !path || delta <= 0) return
  if (document.visibilityState !== 'visible') return
  if (now - lastInput > IDLE_MS) return
  carryMs += delta
  const secs = Math.floor(carryMs / 1000)
  if (secs > 0) {
    carryMs -= secs * 1000
    const r = row()
    if (r) r.seconds += secs
  }
}

function enter() {
  carryMs = 0
  const r = row()
  if (r) r.visits += 1
}

export function flushActivity(useBeacon = false) {
  tick()
  const rows = [...pending.values()].filter(r => r.visits > 0 || r.seconds > 0)
  pending.clear()
  if (!rows.length) return
  const body = JSON.stringify({ rows })
  try {
    if (useBeacon && navigator.sendBeacon) {
      navigator.sendBeacon('/api/activity', new Blob([body], { type: 'application/json' }))
      return
    }
    fetch('/api/activity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {})
  } catch {}
}

/** Zmiana panelu (adresu) albo firmy. */
export function setActivityPage(rawPath: string, company: string | null) {
  const p = normalizeActivityPath(rawPath)
  if (!p) return
  if (p === path && company === companyId) return
  tick()
  const samePath = p === path
  if (samePath && companyId === null) {
    // firma wczytała się chwilę po wejściu: przenosimy to wejście do firmy, bez liczenia drugi raz
    const oldKey = keyOf()
    const old = pending.get(oldKey)
    pending.delete(oldKey)
    companyId = company
    const r = row()
    if (r && old) {
      r.visits += old.visits
      r.seconds += old.seconds
    }
    return
  }
  path = p
  companyId = company
  if (!samePath) tab = ''
  lastInput = Date.now()
  enter()
}

/** Zmiana zakładki na bieżącym panelu (pusta = brak zakładek). */
export function setActivityTab(label: string | null) {
  const t = normalizeTabLabel(label)
  if (t === tab) return
  tick()
  tab = t
  if (path) enter()
}

export function startActivityTracking(): () => void {
  if (enabled) return () => {}
  enabled = true
  lastTick = Date.now()
  lastInput = Date.now()
  const onInput = () => {
    const now = Date.now()
    if (now - lastInput > IDLE_MS) lastTick = now // po bezczynności nie doliczamy przerwy
    lastInput = now
  }
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') flushActivity(true)
    else {
      lastTick = Date.now()
      lastInput = Date.now()
    }
  }
  const onHide = () => flushActivity(true)
  const evs = ['pointerdown', 'keydown', 'scroll', 'wheel', 'touchstart', 'mousemove'] as const
  evs.forEach(e => window.addEventListener(e, onInput, { passive: true, capture: true }))
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onHide)
  timers = [window.setInterval(tick, TICK_MS), window.setInterval(() => flushActivity(false), SEND_MS)]
  return () => {
    flushActivity(true)
    evs.forEach(e => window.removeEventListener(e, onInput, { capture: true }))
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onHide)
    timers.forEach(t => window.clearInterval(t))
    timers = []
    enabled = false
    path = null
    tab = ''
  }
}

/**
 * Zakładki (komponent Tabs): liczymy tylko główne zakładki strony,
 * nie te w okienkach dialogowych ani zagnieżdżone.
 */
export function reportTabsElement(el: HTMLElement | null, active: boolean) {
  if (!el || !enabled) return
  if (el.closest('[role="dialog"],[role="alertdialog"]')) return
  if (!el.closest('main')) return
  if (el.parentElement?.closest('[data-slot="tabs"]')) return
  if (!active) {
    // zakładki zniknęły (np. przejście na inny panel): bez nowego wejścia
    tick()
    tab = ''
    return
  }
  const triggers = Array.from(el.querySelectorAll<HTMLElement>('[data-slot="tabs-trigger"][data-state="active"]')).filter(
    t => t.closest('[data-slot="tabs"]') === el,
  )
  const t = triggers[0]
  if (!t) return
  setActivityTab(t.dataset.trackLabel || t.textContent || '')
}
