'use client'

/**
 * MISK-006 – licznik aktywnego czasu do ankiety (tylko konta demo i tryb testowy; włącza go
 * components/value-survey/value-survey.tsx dopiero, gdy serwer potwierdzi udział).
 * Liczy się tylko praca: kliknięcie, pisanie albo przewijanie daje najwyżej 60 s czasu i tylko,
 * gdy okno jest na wierzchu. Aplikacja otwarta bez ruchu albo w tle się nie liczy.
 */
const ACTIVE_MS = 60_000
const TICK_MS = 15_000
const SEND_MS = 60_000

export function startSurveyTimer(send: (seconds: number) => void): () => void {
  let lastTick = Date.now()
  let lastInput = Date.now()
  let ms = 0

  const tick = (leaving = false) => {
    const now = Date.now()
    const from = lastTick
    lastTick = now
    if (!leaving && (document.visibilityState !== 'visible' || !document.hasFocus())) return
    const until = Math.min(now, lastInput + ACTIVE_MS)
    const d = Math.min(until - from, ACTIVE_MS)
    if (d > 0) ms += d
  }
  const flush = () => {
    tick()
    const s = Math.floor(ms / 1000)
    if (s <= 0) return
    ms -= s * 1000
    send(s)
  }
  const onInput = () => {
    tick()
    lastInput = Date.now()
  }
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') tick(true)
    else lastTick = Date.now()
  }
  const onBlur = () => tick(true)
  const onFocus = () => {
    lastTick = Date.now()
  }
  const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'touchmove', 'input'] as const
  evs.forEach(e => window.addEventListener(e, onInput, { passive: true, capture: true }))
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('blur', onBlur)
  window.addEventListener('focus', onFocus)
  const timers = [window.setInterval(() => tick(), TICK_MS), window.setInterval(flush, SEND_MS)]
  return () => {
    flush()
    evs.forEach(e => window.removeEventListener(e, onInput, { capture: true }))
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('focus', onFocus)
    timers.forEach(t => window.clearInterval(t))
  }
}
