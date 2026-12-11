'use client'

import { useEffect, useRef } from 'react'

/**
 * Etap 3: przerywanie MiSKi głosem. W trybie rozmowy, gdy MiSKa mówi, słuchamy głośności mikrofonu
 * (z wycinaniem echa przeglądarki). Gdy osoba zacznie mówić wyraźnie głośniej niż to, co słychać z głośnika,
 * wołamy `onSpeech` – okno czatu ucisza MiSKę i od razu słucha. Bez rozpoznawania słów i bez wysyłania dźwięku.
 * Plik identyczny w PL, SK i UA.
 */

/** Ile kolejnych pomiarów (co 50 ms) ponad progiem = mowa, a nie stuk czy szum. */
export const BARGE_FRAMES = 5
/** Pomiar tła na początku wypowiedzi MiSKi (echo z głośnika), zanim zaczniemy reagować. */
export const BARGE_CALIBRATE_MS = 600

/** Próg głośności: wyraźnie ponad echo zmierzone na początku i nie niżej niż cichy głos. */
export function bargeThreshold(baseline: number): number {
  return Math.max(0.045, baseline * 2.8)
}

/** Wykrywanie mowy w kolejnych pomiarach: true, gdy `frames` ostatnich pomiarów było ponad progiem. */
export function detectSpeech(levels: readonly number[], threshold: number, frames = BARGE_FRAMES): boolean {
  if (levels.length < frames) return false
  return levels.slice(-frames).every(l => l > threshold)
}

function rms(buf: Float32Array): number {
  let s = 0
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]
  return Math.sqrt(s / buf.length)
}

/**
 * `enabled` – tryb rozmowy włączony (mikrofon trzymamy otwarty, żeby nie pytać przeglądarki co chwilę),
 * `speaking` – MiSKa właśnie mówi (wtedy mierzymy), `onSpeech` – osoba zaczęła mówić.
 */
export function useBargeIn(enabled: boolean, speaking: boolean, onSpeech: () => void) {
  const cb = useRef(onSpeech)
  cb.current = onSpeech
  const audio = useRef<{ ctx: AudioContext; stream: MediaStream; analyser: AnalyserNode } | null>(null)

  // mikrofon na czas rozmowy
  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return
    let cancelled = false
    navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      .then(stream => {
        if (cancelled) return stream.getTracks().forEach(t => t.stop())
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (!Ctx) return stream.getTracks().forEach(t => t.stop())
        const ctx = new Ctx()
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 1024
        ctx.createMediaStreamSource(stream).connect(analyser)
        audio.current = { ctx, stream, analyser }
      })
      .catch(() => {
        /* bez zgody na mikrofon – zostaje przycisk „Przerwij” */
      })
    return () => {
      cancelled = true
      const a = audio.current
      audio.current = null
      a?.stream.getTracks().forEach(t => t.stop())
      void a?.ctx.close().catch(() => {})
    }
  }, [enabled])

  // pomiar tylko, gdy MiSKa mówi
  useEffect(() => {
    if (!enabled || !speaking) return
    const started = Date.now()
    const levels: number[] = []
    let baseline = 0
    let fired = false
    const t = setInterval(() => {
      const a = audio.current
      if (!a || fired) return
      if (a.ctx.state === 'suspended') void a.ctx.resume().catch(() => {})
      const buf = new Float32Array(a.analyser.fftSize)
      a.analyser.getFloatTimeDomainData(buf)
      const level = rms(buf)
      if (Date.now() - started < BARGE_CALIBRATE_MS) {
        baseline = Math.max(baseline, level)
        return
      }
      levels.push(level)
      if (levels.length > 20) levels.shift()
      if (detectSpeech(levels, bargeThreshold(baseline))) {
        fired = true
        cb.current()
      }
    }, 50)
    return () => clearInterval(t)
  }, [enabled, speaking])
}
