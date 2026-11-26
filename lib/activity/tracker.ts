'use client'

import { normalizeActionLabel, normalizeActivityPath, normalizeTabLabel } from './path'

/**
 * Licznik aktywności w przeglądarce: ile razy ktoś wszedł na panel/zakładkę
 * i ile czasu tam spędził. Liczy się tylko faktyczna praca: każde kliknięcie,
 * pisanie lub przewinięcie kółkiem/palcem daje najwyżej 60 s czasu, i to tylko gdy
 * okno programu jest na wierzchu (aktywne). Strona otwarta w tle albo bez ruchu się nie liczy. Sumy wysyłamy co minutę
 * i przy zamknięciu strony do /api/activity (superadmina serwer pomija).
 */

/** Ile czasu po ostatnim kliknięciu/pisaniu uznajemy za pracę (czytanie, myślenie). */
const ACTIVE_MS = 60_000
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
/** Kliknięcia w przyciski: firma|panel|napis → liczba. */
const actions = new Map<string, { company_id: string | null; path: string; action: string; clicks: number }>()
/** Zakładki widoczne na panelach (także nieklikane) – katalog do listy „nieużywane”. */
const catalog = new Map<string, Set<string>>()
const catalogSent = new Set<string>()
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

/** @param leaving true przy utracie fokusu: rozliczamy czas do tej chwili, choć okno już jest w tle */
function tick(leaving = false) {
  const now = Date.now()
  const from = lastTick
  lastTick = now
  if (!enabled || !path) return
  if (!leaving && (document.visibilityState !== 'visible' || !document.hasFocus())) return
  const until = Math.min(now, lastInput + ACTIVE_MS)
  const ms = Math.min(until - from, MAX_DELTA_MS)
  if (ms <= 0) return
  carryMs += ms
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
  tick(useBeacon) // przy zamykaniu/ukrywaniu strony rozliczamy czas do tej chwili
  const rows = [...pending.values()].filter(r => r.visits > 0 || r.seconds > 0)
  pending.clear()
  const acts = [...actions.values()]
  actions.clear()
  const cat = [...catalog.entries()].map(([p, tabs]) => ({ path: p, tabs: [...tabs] }))
  catalog.clear()
  if (!rows.length && !acts.length && !cat.length) return
  const body = JSON.stringify({ rows, actions: acts, catalog: cat })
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
    tick() // rozlicz czas do teraz według poprzedniej aktywności
    lastInput = Date.now()
  }
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') flushActivity(true)
    else lastTick = Date.now() // powrót do karty sam w sobie nie jest pracą
  }
  const onBlur = () => tick(true)
  const onFocus = () => {
    lastTick = Date.now()
  }
  const onHide = () => flushActivity(true)
  const onClick = (e: MouseEvent) => {
    const target = e.target as Element | null
    const el = target?.closest?.('button, [role="button"], [role="menuitem"], a[data-track-label]') as HTMLElement | null
    if (!el || !path) return
    // pomijamy zakładki, menu boczne, nagłówek i wiersze list (tam napis to zwykle dane, np. nazwa kontrahenta)
    if (el.closest('[data-slot="tabs-trigger"], [data-sidebar], header, tr, [role="row"], [role="option"], [data-no-track]')) return
    if (!el.closest('main, [role="dialog"], [role="alertdialog"], [role="menu"]')) return
    const label = normalizeActionLabel(el.dataset.trackLabel || el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '')
    if (!label) return
    const k = `${companyId ?? ''}|${path}|${label}`
    const a = actions.get(k) ?? { company_id: companyId, path, action: label, clicks: 0 }
    a.clicks += 1
    actions.set(k, a)
  }
  // tylko działania człowieka: klik, pisanie, przewijanie kółkiem/palcem (bez samego ruchu myszą)
  const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'touchmove', 'input'] as const
  evs.forEach(e => window.addEventListener(e, onInput, { passive: true, capture: true }))
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onHide)
  window.addEventListener('blur', onBlur)
  window.addEventListener('focus', onFocus)
  document.addEventListener('click', onClick, { capture: true })
  timers = [window.setInterval(() => tick(), TICK_MS), window.setInterval(() => flushActivity(false), SEND_MS)]
  return () => {
    flushActivity(true)
    evs.forEach(e => window.removeEventListener(e, onInput, { capture: true }))
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onHide)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('focus', onFocus)
    document.removeEventListener('click', onClick, { capture: true })
    timers.forEach(t => window.clearInterval(t))
    timers = []
    enabled = false
    path = null
    tab = ''
  }
}

/** Zakładki: główne zakładki strony i zagnieżdżone („Zakładka › Podzakładka”), bez okienek dialogowych. */
const TABS = '[data-slot="tabs"]'
const ownTriggers = (el: HTMLElement, sel = '') =>
  Array.from(el.querySelectorAll<HTMLElement>(`[data-slot="tabs-trigger"]${sel}`)).filter(t => t.closest(TABS) === el)
const triggerLabel = (t: HTMLElement) => normalizeTabLabel(t.dataset.trackLabel || t.textContent || '')
const activeLabel = (el: HTMLElement) => {
  const t = ownTriggers(el, '[data-state="active"]')[0]
  return t ? triggerLabel(t) : ''
}
/** Najbliższe zakładki zagnieżdżone w aktywnej treści (nieaktywne treści Radix nie renderuje). */
const nestedTabs = (el: HTMLElement) =>
  Array.from(el.querySelectorAll<HTMLElement>(TABS)).find(n => n.parentElement?.closest(TABS) === el) ?? null

function topTabs(el: HTMLElement): HTMLElement {
  let top = el
  for (let p = el.parentElement?.closest<HTMLElement>(TABS); p && p.closest('main'); p = p.parentElement?.closest<HTMLElement>(TABS)) top = p
  return top
}

export function reportTabsElement(el: HTMLElement | null, active: boolean) {
  if (!el || !enabled) return
  if (el.closest('[role="dialog"],[role="alertdialog"]')) return
  if (!el.closest('main')) return
  const nested = !!el.parentElement?.closest(TABS)
  if (!active) {
    if (nested) return
    // zakładki zniknęły (np. przejście na inny panel): bez nowego wejścia
    tick()
    tab = ''
    return
  }
  if (!path) return

  // pełna ścieżka zakładek od najwyższej do najgłębszej aktywnej
  const chain: string[] = []
  const prefixOf = new Map<HTMLElement, string>()
  for (let cur: HTMLElement | null = topTabs(el); cur && chain.length < 4; cur = nestedTabs(cur)) {
    prefixOf.set(cur, chain.join(' › '))
    const l = activeLabel(cur)
    if (!l) break
    chain.push(l)
  }

  // katalog: wszystkie zakładki widocznych poziomów (także nieklikane)
  for (const [lvl, prefix] of prefixOf) {
    for (const t of ownTriggers(lvl)) {
      const name = triggerLabel(t)
      if (!name) continue
      const label = normalizeTabLabel(prefix ? `${prefix} › ${name}` : name)
      const k = `${path}|${label}`
      if (catalogSent.has(k)) continue
      catalogSent.add(k)
      const set = catalog.get(path) ?? new Set<string>()
      set.add(label)
      catalog.set(path, set)
    }
  }
  if (chain.length) setActivityTab(chain.join(' › '))
}
