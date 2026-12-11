'use client'

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Mic, Square, Volume2, VolumeX } from 'lucide-react'
import { toast } from 'sonner'
import { joinDictation, speakableText, speechChunks } from '@/lib/si-msk/voice'
import { cn } from '@/lib/utils'
import { VOICE_LOCALE } from '@/lib/voice/voice-locale'

/**
 * Rozmowa głosem z MiSKĄ (bez nowych usług: rozpoznawanie i synteza mowy wbudowane w przeglądarkę).
 * - Dyktowanie: przycisk mikrofonu → mówisz po polsku → tekst pojawia się w polu pytania,
 *   a po chwili ciszy pytanie wysyła się samo. Ponowne dotknięcie kończy i wysyła od razu.
 * - Odczyt: odpowiedź na pytanie zadane głosem MiSKA czyta na głos; przy każdej odpowiedzi
 *   jest też głośnik „Przeczytaj na głos”.
 * Działa w Chrome, Edge i Safari (komputer, Android, iPhone). W przeglądarce bez obsługi
 * (np. Firefox) mikrofon się nie pokazuje – zostaje mikrofon klawiatury telefonu.
 */

function recognitionCtor(): any {
  if (typeof window === 'undefined') return null
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null
}

/* ───────────────────────── odczyt na głos ───────────────────────── */

let speakingListeners: Array<(id: string | null) => void> = []
let currentSpeakingId: string | null = null
function setSpeaking(id: string | null) {
  currentSpeakingId = id
  speakingListeners.forEach(l => l(id))
}

function polishVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices()
  // głos w języku wersji (sk / uk), nie polski – odpowiedzi MiSKI są w języku wersji
  const pl = voices.filter(v => v.lang?.toLowerCase().startsWith(VOICE_LOCALE.lang))
  // głosy „Google”/„Natural”/„Online” brzmią najlepiej
  return pl.find(v => /google|natural|online|zosia|paulina/i.test(v.name)) ?? pl[0] ?? null
}

export function speechOutputSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

/* naturalny głos (etap 8): OpenAI przez /api/si-msk/glos; bez klucza albo przy błędzie – głos przeglądarki */
let natural: boolean | null = null // null = nie wiadomo, false = brak klucza w tej sesji
let audioEl: HTMLAudioElement | null = null
let ttsAbort: AbortController | null = null
const NATURAL_MAX = 1500
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='

function audio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null
  if (!audioEl) audioEl = new Audio()
  return audioEl
}

export function stopSpeaking() {
  ttsAbort?.abort()
  ttsAbort = null
  if (audioEl) {
    audioEl.pause()
    audioEl.onended = null
    audioEl.onerror = null
  }
  if (speechOutputSupported()) window.speechSynthesis.cancel()
  setSpeaking(null)
}

/** true = gra albo przerwane; false = użyj głosu przeglądarki. */
async function speakNatural(id: string, text: string): Promise<boolean> {
  const a = audio()
  if (!a || natural === false || text.length > NATURAL_MAX) return false
  const ac = new AbortController()
  ttsAbort = ac
  try {
    const r = await fetch('/api/si-msk/glos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal: ac.signal })
    if (r.status === 204) {
      natural = false
      return false
    }
    if (!r.ok) return false
    const blob = await r.blob()
    if (ac.signal.aborted || currentSpeakingId !== id) return true
    const url = URL.createObjectURL(blob)
    const done = () => {
      URL.revokeObjectURL(url)
      if (currentSpeakingId === id) setSpeaking(null)
    }
    a.onended = done
    a.onerror = done
    a.src = url
    await a.play()
    natural = true
    return true
  } catch {
    return ac.signal.aborted
  }
}

/** Czyta odpowiedź MiSKI: naturalnym głosem (gdy jest klucz OpenAI), inaczej głosem przeglądarki. `id` = która odpowiedź jest czytana. */
export function speakText(id: string, text: string) {
  stopSpeaking()
  const clean = speakableText(text).trim()
  if (!clean) return
  setSpeaking(id)
  void speakNatural(id, clean).then(ok => {
    if (!ok && currentSpeakingId === id) speakBrowser(id, text)
  })
}

/** Głos wbudowany w przeglądarkę (zapas). */
function speakBrowser(id: string, text: string) {
  if (!speechOutputSupported()) return setSpeaking(null)
  const synth = window.speechSynthesis
  synth.cancel()
  const chunks = speechChunks(speakableText(text))
  if (!chunks.length) return setSpeaking(null)
  const voice = polishVoice()
  setSpeaking(id)
  chunks.forEach((chunk, i) => {
    const u = new SpeechSynthesisUtterance(chunk)
    u.lang = VOICE_LOCALE.bcp47
    if (voice) u.voice = voice
    u.rate = 1.05
    if (i === chunks.length - 1) {
      u.onend = () => currentSpeakingId === id && setSpeaking(null)
    }
    u.onerror = () => currentSpeakingId === id && setSpeaking(null)
    synth.speak(u)
  })
}

/** iPhone pozwala mówić tylko po dotknięciu: „budzimy” syntezę przy kliknięciu mikrofonu. */
function unlockSpeech() {
  const a = audio()
  if (a && natural !== false) {
    a.src = SILENT_WAV
    a.play().catch(() => undefined)
  }
  if (!speechOutputSupported()) return
  try {
    const u = new SpeechSynthesisUtterance(' ')
    u.volume = 0
    window.speechSynthesis.speak(u)
  } catch {
    /* bez znaczenia */
  }
}

export function useSpeakingId() {
  const [id, setId] = useState<string | null>(currentSpeakingId)
  useEffect(() => {
    speakingListeners.push(setId)
    return () => {
      speakingListeners = speakingListeners.filter(l => l !== setId)
    }
  }, [])
  return id
}

/** Głośnik przy odpowiedzi MiSKI: czyta ją na głos albo przerywa czytanie. */
export function SpeakButton({ id, text, className }: { id: string; text: string; className?: string }) {
  const speakingId = useSpeakingId()
  const [supported, setSupported] = useState(false)
  useEffect(() => {
    setSupported(speechOutputSupported())
    // lista głosów w Chrome ładuje się z opóźnieniem
    if (speechOutputSupported()) window.speechSynthesis.getVoices()
  }, [])
  if (!supported) return null
  const active = speakingId === id
  return (
    <button
      type="button"
      onClick={() => (active ? stopSpeaking() : speakText(id, text))}
      aria-label={active ? 'Zatrzymaj czytanie' : 'Przeczytaj na głos'}
      title={active ? 'Zatrzymaj czytanie' : 'Przeczytaj na głos'}
      className={cn(
        'inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
        active && 'text-primary',
        className,
      )}
    >
      {active ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
    </button>
  )
}

/**
 * Po pytaniu zadanym głosem czyta najnowszą odpowiedź MiSKI.
 * Wywołaj `markVoiceQuestion()` tuż przed wysłaniem podyktowanego pytania.
 */
export function useReadAnswerAloud(messages: Array<{ role: string; content: string; error?: boolean }>, busy: boolean) {
  const pending = useRef(false)
  const seen = useRef(messages.length)
  useEffect(() => {
    if (busy) return
    const last = messages[messages.length - 1]
    if (pending.current && messages.length > seen.current && last?.role === 'assistant') {
      pending.current = false
      speakText(`m${messages.length - 1}`, last.content)
    }
    seen.current = messages.length
  }, [messages, busy])
  useEffect(() => () => stopSpeaking(), [])
  return useCallback(() => {
    pending.current = true
    seen.current = messages.length
  }, [messages.length])
}

/* ───────────────────────── dyktowanie ───────────────────────── */

/**
 * Dyktowanie po polsku. `getText`/`setText` to pole pytania (tekst doklejamy do tego, co już jest),
 * `onDone` dostaje cały tekst po zakończeniu mówienia (wtedy wysyłamy pytanie).
 */
export function useDictation({
  getText,
  setText,
  onDone,
  lang = VOICE_LOCALE.bcp47,
  onEmpty,
}: {
  getText: () => string
  setText: (t: string) => void
  onDone: (t: string) => void
  /** Język rozpoznawania mowy (np. 'sk-SK' w onboardingu). */
  lang?: string
  /** Koniec słuchania bez słów (cisza albo błąd mikrofonu – `failed`); tryb rozmowy liczy puste próby */
  onEmpty?: (failed: boolean) => void
}) {
  const [supported, setSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const rec = useRef<any>(null)
  const cb = useRef({ getText, setText, onDone, onEmpty })
  cb.current = { getText, setText, onDone, onEmpty }

  useEffect(() => {
    setSupported(!!recognitionCtor())
    return () => {
      try {
        rec.current?.abort()
      } catch {
        /* już zamknięte */
      }
    }
  }, [])

  const stop = useCallback(() => {
    try {
      rec.current?.stop()
    } catch {
      setListening(false)
    }
  }, [])

  const start = useCallback(() => {
    const SR = recognitionCtor()
    if (!SR) return
    stopSpeaking()
    unlockSpeech()
    const base = cb.current.getText()
    let finalText = ''
    let interim = ''
    let failed = false
    const r = new SR()
    r.lang = lang
    // bez „continuous”: przeglądarka sama kończy po chwili ciszy (pewniejsze na Androidzie i iPhonie)
    r.continuous = false
    r.interimResults = true
    r.maxAlternatives = 1
    r.onresult = (e: any) => {
      interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0]?.transcript ?? ''
        if (e.results[i].isFinal) finalText = joinDictation(finalText, t)
        else interim = joinDictation(interim, t)
      }
      cb.current.setText(joinDictation(base, joinDictation(finalText, interim)))
    }
    r.onerror = (e: any) => {
      failed = e?.error !== 'no-speech' && e?.error !== 'aborted'
      if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
        toast.error('Brak dostępu do mikrofonu. Zezwól stronie na mikrofon (ikonka kłódki obok adresu) i spróbuj ponownie.')
      } else if (e?.error === 'audio-capture') {
        toast.error('Nie znaleziono mikrofonu w tym urządzeniu.')
      } else if (e?.error === 'network') {
        toast.error('Rozpoznawanie mowy wymaga internetu. Sprawdź połączenie.')
      }
    }
    r.onend = () => {
      setListening(false)
      rec.current = null
      const spoken = joinDictation(finalText, interim)
      if (!spoken) {
        if (!failed) cb.current.setText(base)
        cb.current.onEmpty?.(failed)
        return
      }
      const full = joinDictation(base, spoken)
      cb.current.setText(full)
      cb.current.onDone(full)
    }
    rec.current = r
    try {
      r.start()
      setListening(true)
    } catch {
      setListening(false)
    }
  }, [lang])

  const toggle = useCallback(() => (listening ? stop() : start()), [listening, start, stop])

  return { supported, listening, toggle, stop, start }
}

/** Przycisk mikrofonu w polu pytania do MiSKI. */
export function MicButton({
  listening,
  onClick,
  disabled,
  className,
}: {
  listening: boolean
  onClick: () => void
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={listening}
      aria-label={listening ? 'Zakończ mówienie i wyślij' : 'Zapytaj głosem'}
      title={listening ? 'Słucham… dotknij, aby zakończyć i wysłać' : 'Zapytaj głosem (mikrofon)'}
      className={cn(
        'relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-muted-foreground transition-colors hover:bg-muted disabled:opacity-40',
        listening && 'border-red-500 bg-red-500 text-white hover:bg-red-600',
        className,
      )}
    >
      {listening && <span className="absolute inset-0 animate-ping rounded-[inherit] bg-red-500/40" aria-hidden />}
      {listening ? <Square className="relative h-3.5 w-3.5 fill-current" /> : <Mic className="h-4 w-4" />}
    </button>
  )
}
