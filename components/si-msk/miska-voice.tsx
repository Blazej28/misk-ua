'use client'

import { VOICE_LOCALE } from '@/lib/voice/voice-locale'

/* eslint-disable @typescript-eslint/no-explicit-any */
import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Mic, Square, Volume2, VolumeX } from 'lucide-react'
import { toast } from 'sonner'
import { joinDictation, speakableText, speechChunks } from '@/lib/si-msk/voice'
import { cn } from '@/lib/utils'

/**
 * Głos w czacie z MiSKą (bez nowych usług: rozpoznawanie i synteza mowy wbudowane w przeglądarkę).
 * - Dyktowanie: przycisk mikrofonu → mówisz po polsku → tekst pojawia się w polu pytania,
 *   aż klikniesz mikrofon drugi raz (cisza nie kończy nagrywania); wtedy pytanie się wysyła.
 * - Odczyt: odpowiedź na pytanie zadane głosem MiSKa czyta na głos; przy każdej odpowiedzi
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

/* naturalny głos: ElevenLabs albo OpenAI przez /api/si-msk/glos; bez klucza albo przy błędzie – głos przeglądarki */
// Nie zapamiętujemy „brak naturalnego głosu” (204): w tej samej karcie można przejść z demo na swoje konto, gdzie głos jest.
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
  if (!a || text.length > NATURAL_MAX) return false
  const ac = new AbortController()
  ttsAbort = ac
  try {
    const r = await fetch('/api/si-msk/glos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: ac.signal,
    })
    if (!r.ok || r.status === 204) return false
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
    return true
  } catch {
    return ac.signal.aborted
  }
}

/** Czyta odpowiedź MiSKI: naturalnym głosem (gdy jest ustawiony w Vercelu), inaczej głosem przeglądarki. `id` = która odpowiedź jest czytana. */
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
    u.lang = APP_LOCALE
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
  if (a) {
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

/** Głośnik przy odpowiedzi MiSKi: czyta ją na głos albo przerywa czytanie. */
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
 * Po pytaniu zadanym głosem czyta najnowszą odpowiedź MiSKi.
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

/**
 * Pasek „Mówię…” z przyciskiem „Przerwij”, widoczny, gdy MiSKa czyta odpowiedź.
 * Bez przerywania głosem: gdy MiSKa mówi, mikrofon jest wyłączony (inaczej słyszała samą siebie i dyktowała to do pola pytania).
 */
export function SpeakingInterruptBar({ disabled, className }: { disabled?: boolean; className?: string }) {
  const speakingId = useSpeakingId()
  const speaking = !!speakingId && !disabled
  if (!speaking) return null
  return (
    <div
      role="status"
      className={cn(
        'flex items-center gap-2 rounded-xl bg-primary/10 px-2.5 py-1.5 text-[12px] text-primary',
        className,
      )}
    >
      <Volume2 className="h-3.5 w-3.5 shrink-0 animate-pulse" aria-hidden />
      <span className="min-w-0 flex-1 font-medium">Mówię…</span>
      <button
        type="button"
        onClick={() => stopSpeaking()}
        className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground"
      >
        <Square className="h-3 w-3 fill-current" /> Przerwij
      </button>
    </div>
  )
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
  manualStop = false,
}: {
  getText: () => string
  setText: (t: string) => void
  onDone: (t: string) => void
  /** Język rozpoznawania mowy (domyślnie język wersji) */
  lang?: string
  /** Koniec słuchania bez słów (cisza albo błąd mikrofonu – `failed`) */
  onEmpty?: (failed: boolean) => void
  /**
   * Słucha, aż użytkownik sam kliknie mikrofon drugi raz (cisza i przerwy nie kończą dyktowania –
   * przeglądarka, która sama przestaje słuchać, jest od razu uruchamiana ponownie). Domyślnie: koniec po chwili ciszy.
   */
  manualStop?: boolean
}) {
  const [supported, setSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const rec = useRef<any>(null)
  /** true = użytkownik chce dalej słuchać (manualStop) */
  const wanted = useRef(false)
  const cb = useRef({ getText, setText, onDone, onEmpty })
  cb.current = { getText, setText, onDone, onEmpty }
  /**
   * Tekst już przekazany do pola, którego pole jeszcze nie pokazało (`before` = co wtedy było w polu). Kolejny wynik
   * mikrofonu może przyjść przed odświeżeniem ekranu; bez tego stara treść wyglądałaby jak ręczna poprawka i słowa by ginęły.
   */
  const unseen = useRef<{ before: string; text: string } | null>(null)
  const readText = useCallback(() => {
    const now = cb.current.getText()
    if (unseen.current && now !== unseen.current.before) unseen.current = null
    return unseen.current?.text ?? now
  }, [])
  const writeText = useCallback((text: string) => {
    unseen.current = { before: cb.current.getText(), text }
    cb.current.setText(text)
  }, [])
  // pole się odświeżyło – od teraz liczy się to, co w nim jest (także po ręcznej poprawce)
  useEffect(() => {
    if (unseen.current && cb.current.getText() !== unseen.current.before) unseen.current = null
  })

  useEffect(() => {
    setSupported(!!recognitionCtor())
    return () => {
      wanted.current = false
      try {
        rec.current?.abort()
      } catch {
        /* już zamknięte */
      }
    }
  }, [])

  const stop = useCallback(() => {
    wanted.current = false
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
    wanted.current = manualStop
    unseen.current = null // nowe dyktowanie zaczyna od tego, co jest w polu (np. pustego po wysłaniu)
    let startBase = readText()
    let spokenAll = '' // wszystko podyktowane od kliknięcia (przez kolejne sesje przeglądarki)
    let fatal = false
    let shown: string | null = null // co ostatnio wpisaliśmy w pole (inny tekst = użytkownik poprawił go ręcznie)
    let edited = false
    // Chrome na Androidzie przy „continuous” powtarza w wynikach poprzednie słowa, więc tam słuchamy krótkimi sesjami
    const continuous = manualStop && !/Android/i.test(navigator.userAgent)
    const run = () => {
      let base = joinDictation(startBase, spokenAll)
      let skipTo = 0 // wyniki sprzed ręcznej poprawki – są już w polu
      let heard = 0
      let finalText = ''
      let interim = ''
      let failed = false
      const r = new SR()
      r.lang = APP_LOCALE
      // bez „continuous” przeglądarka sama kończy po chwili ciszy (pewniejsze na Androidzie i iPhonie);
      // przy manualStop słuchamy ciągle i po każdym samoczynnym końcu startujemy od nowa
      r.continuous = continuous
      r.interimResults = true
      r.maxAlternatives = 1
      r.onresult = (e: any) => {
        // poprawka z klawiatury w trakcie słuchania: zostaje, a kolejne słowa dopisują się za nią
        if (manualStop && shown !== null && readText() !== shown) {
          startBase = base = readText()
          spokenAll = finalText = ''
          skipTo = heard
          edited = true
        }
        heard = e.results.length
        interim = ''
        for (let i = Math.max(e.resultIndex, skipTo); i < e.results.length; i++) {
          const t = e.results[i][0]?.transcript ?? ''
          if (e.results[i].isFinal) finalText = joinDictation(finalText, t)
          else interim = joinDictation(interim, t)
        }
        shown = joinDictation(base, joinDictation(finalText, interim))
        writeText(shown)
      }
      r.onerror = (e: any) => {
        failed = e?.error !== 'no-speech' && e?.error !== 'aborted'
        if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
          fatal = true
          toast.error(
            'Brak dostępu do mikrofonu. Zezwól stronie na mikrofon (ikonka kłódki obok adresu) i spróbuj ponownie.',
          )
        } else if (e?.error === 'audio-capture') {
          fatal = true
          toast.error('Nie znaleziono mikrofonu w tym urządzeniu.')
        } else if (e?.error === 'network') {
          fatal = true
          toast.error('Rozpoznawanie mowy wymaga internetu. Sprawdź połączenie.')
        }
      }
      r.onend = () => {
        if (manualStop && shown !== null && readText() !== shown) {
          startBase = readText()
          spokenAll = finalText = interim = ''
          shown = startBase
          edited = true
        }
        const spoken = joinDictation(finalText, interim)
        spokenAll = joinDictation(spokenAll, spoken)
        // przerwa w mówieniu albo limit przeglądarki – słuchamy dalej, dopóki użytkownik nie kliknie „stop”
        if (wanted.current && !fatal && rec.current === r) {
          try {
            run()
            return
          } catch {
            /* nie udało się wznowić – kończymy normalnie */
          }
        }
        wanted.current = false
        setListening(false)
        rec.current = null
        const full = joinDictation(startBase, spokenAll)
        if (!full || (!spokenAll && !edited)) {
          if (!failed) writeText(startBase)
          cb.current.onEmpty?.(failed)
          return
        }
        writeText(full)
        cb.current.onDone(full)
      }
      rec.current = r
      r.start()
    }
    try {
      run()
      setListening(true)
    } catch {
      wanted.current = false
      setListening(false)
    }
  }, [manualStop, readText, writeText])

  const toggle = useCallback(() => (listening ? stop() : start()), [listening, start, stop])

  return { supported, listening, toggle, stop, start }
}

/** Przycisk mikrofonu w polu pytania do MiSKi. */
export function MicButton({
  listening,
  onClick,
  disabled,
  className,
  label,
  activeLabel,
}: {
  listening: boolean
  onClick: () => void
  disabled?: boolean
  className?: string
  /** podpis przycisku (domyślnie „Zapytaj głosem”) */
  label?: string
  /** podpis w trakcie słuchania */
  activeLabel?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={listening}
      aria-label={listening ? (activeLabel ?? 'Zakończ mówienie i wyślij') : (label ?? 'Zapytaj głosem')}
      title={
        listening ? (activeLabel ?? 'Słucham… dotknij, aby zakończyć i wysłać') : (label ?? 'Zapytaj głosem (mikrofon)')
      }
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
