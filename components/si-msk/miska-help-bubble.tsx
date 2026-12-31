'use client'

import { useEffect, useState } from 'react'
import { isSplashOnScreen } from '@/components/brand/miska-loading-screen'
import { HELP_BUBBLE_LAW_TEXTS, HELP_BUBBLE_TEXTS } from '@/lib/si-msk/help-bubble-texts'
import type { HelpBubbleAction, HelpBubbleVariant } from '@/lib/si-msk/help-bubble'

/**
 * Dymek nad ikonką MiSKi: „Czy mogę Ci w czymś pomóc?” z przyciskami „Rozpocznij czat” i „Nie, dziękuję”.
 * Kiedy się pokazuje, decyduje serwer (/api/si-msk/dymek, lib/si-msk/help-bubble.ts): 3 pierwsze logowania,
 * potem co 30 dni, nigdy w „Widoku jako”. Czeka, aż zniknie ekran ładowania i nie ma otwartego okna,
 * żeby niczego nie zasłaniać.
 */

const CHECK_MS = 1000
/** Ile kolejnych sprawdzeń z rzędu ekran musi być „wolny”, zanim pokażemy dymek (~3 s spokoju). */
const QUIET_CHECKS = 3
/** Po takim czasie bez wolnego ekranu odpuszczamy (spróbujemy przy następnym wejściu). */
const GIVE_UP_MS = 2 * 60 * 1000

function screenIsFree(): boolean {
  if (typeof document === 'undefined' || document.visibilityState !== 'visible') return false
  if (isSplashOnScreen()) return false
  return !document.querySelector('[role="dialog"], [role="alertdialog"]')
}

function send(action: HelpBubbleAction) {
  fetch('/api/si-msk/dymek', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
    keepalive: true,
  }).catch(() => {})
}

export function MiskaHelpBubble({ onStartChat }: { onStartChat: (variant: HelpBubbleVariant) => void }) {
  const [visible, setVisible] = useState(false)
  const [variant, setVariant] = useState<HelpBubbleVariant>('ogolny')
  const T = variant === 'przepisy' ? HELP_BUBBLE_LAW_TEXTS : HELP_BUBBLE_TEXTS

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setInterval> | null = null
    fetch('/api/si-msk/dymek', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled || !d?.show) return
        if (d.variant === 'przepisy') setVariant('przepisy')
        const startedAt = Date.now()
        let quiet = 0
        timer = setInterval(() => {
          quiet = screenIsFree() ? quiet + 1 : 0
          if (quiet >= QUIET_CHECKS) {
            if (timer) clearInterval(timer)
            timer = null
            if (cancelled) return
            setVisible(true)
            send('shown')
          } else if (Date.now() - startedAt > GIVE_UP_MS && timer) {
            clearInterval(timer)
            timer = null
          }
        }, CHECK_MS)
      })
      .catch(() => {})
    return () => {
      cancelled = true
      if (timer) clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (!visible) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVisible(false)
        send('dismiss')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [visible])

  if (!visible) return null

  return (
    <div
      role="status"
      aria-label={T.label}
      className="fixed bottom-[6.25rem] right-6 z-40 w-[300px] max-md:hidden animate-in fade-in slide-in-from-bottom-2 duration-300"
    >
      <div className="relative rounded-3xl bg-slate-900 px-5 pb-5 pt-4 text-center text-white shadow-2xl shadow-slate-900/40 ring-1 ring-white/10">
        <p className="text-lg font-semibold leading-snug">{T.title}</p>
        <p className="mt-2 text-[13px] leading-relaxed text-white/80">{T.body}</p>
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              setVisible(false)
              send('chat')
              onStartChat(variant)
            }}
            className="rounded-xl bg-sky-200 px-4 py-2 text-sm font-semibold text-slate-900 transition-colors hover:bg-sky-100"
          >
            {T.start}
          </button>
          <button
            type="button"
            onClick={() => {
              setVisible(false)
              send('dismiss')
            }}
            className="rounded-xl border border-white/70 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10"
          >
            {T.dismiss}
          </button>
        </div>
        {/* ogonek wskazujący ikonkę MiSKi pod spodem */}
        <span aria-hidden className="absolute -bottom-1.5 right-7 h-3 w-3 rotate-45 bg-slate-900" />
      </div>
    </div>
  )
}
