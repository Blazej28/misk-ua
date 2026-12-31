'use client'

import { useSyncExternalStore } from 'react'
import { stopSpeaking } from '@/components/si-msk/miska-voice'
import { clipId, clipUrl, MOUTH_FPS, mouthTrack } from '@/lib/tour/narration'

/**
 * Odtwarzanie nagranych tekstów samouczka. Jeden odtwarzacz na całą kartę przeglądarki (kolejny krok przerywa poprzedni),
 * a z nagrania liczony jest ruch ust MiSKi. Brak nagrania = cisza, samouczek działa dalej.
 */
export type NarratorState = 'cisza' | 'wczytuje' | 'mowi' | 'zablokowane' | 'brak'

let audio: HTMLAudioElement | null = null
let state: NarratorState = 'cisza'
let track: Float32Array | null = null
let turn = 0
/** Wznowienie nagrania zatrzymanego przez przeglądarkę (samouczek otwarty sam, bez kliknięcia). */
let resume: (() => void) | null = null
const listeners = new Set<() => void>()
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='

interface Loaded {
  url: string
  track: Float32Array | null
}
const cache = new Map<string, Promise<Loaded | null>>()

function set(next: NarratorState) {
  if (state === next) return
  state = next
  listeners.forEach(l => l())
}

async function mouthOf(bytes: ArrayBuffer): Promise<Float32Array | null> {
  try {
    // Sam odczyt próbek (bez odtwarzania przez Web Audio): na iPhonie dźwięk idzie zwykłym odtwarzaczem
    const pcm = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(bytes)
    return mouthTrack(pcm.getChannelData(0), pcm.sampleRate)
  } catch {
    return null
  }
}

function load(text: string): Promise<Loaded | null> {
  const id = clipId(text)
  let p = cache.get(id)
  if (!p) {
    p = fetch(clipUrl(text))
      .then(async r => {
        if (!r.ok) return null
        const blob = await r.blob()
        return { url: URL.createObjectURL(blob), track: await mouthOf(await blob.arrayBuffer()) }
      })
      .catch(() => null)
    cache.set(id, p)
    // Błąd sieci albo świeżo dograny tekst: następnym razem próbujemy znowu
    void p.then(v => {
      if (!v) cache.delete(id)
    })
  }
  return p
}

/** Wczytuje nagranie wcześniej (następny krok), żeby MiSKa zaczęła mówić bez czekania. */
export function preloadNarration(text: string) {
  void load(text)
}

/** Wywołaj w obsłudze kliknięcia: iPhone pozwala odtwarzać dźwięk tylko z odtwarzacza „obudzonego” dotknięciem. */
export function unlockNarrator() {
  if (audio) return
  audio = new Audio(SILENT_WAV)
  audio.play().catch(() => undefined)
}

function dropResume() {
  if (resume) document.removeEventListener('click', resume, true)
  resume = null
}

export function stopNarration() {
  turn++
  dropResume()
  if (audio) {
    audio.onended = null
    audio.onerror = null
    audio.pause()
  }
  track = null
  set('cisza')
}

/** true = nagranie dobiegło końca; false = nie ma nagrania, przerwane albo zablokowane przez przeglądarkę. */
export async function narrate(text: string): Promise<boolean> {
  stopNarration()
  const my = turn
  set('wczytuje')
  const clip = await load(text)
  if (my !== turn) return false
  if (!clip) {
    set('brak')
    return false
  }
  stopSpeaking() // odpowiedź z czatu nie może nakładać się na samouczek
  const a = (audio ??= new Audio())
  a.src = clip.url
  return new Promise<boolean>(resolve => {
    const finish = (next: NarratorState, ok: boolean) => {
      if (my === turn) {
        track = null
        set(next)
      }
      resolve(ok)
    }
    a.onended = () => finish('cisza', true)
    a.onerror = () => finish('brak', false)
    const speaks = () => {
      if (my !== turn) return resolve(false)
      track = clip.track
      set('mowi')
    }
    a.play().then(speaks, () => {
      finish('zablokowane', false)
      if (my !== turn) return
      // Przeglądarka pozwala mówić dopiero po dotknięciu strony: MiSKa zaczyna przy pierwszym kliknięciu gdziekolwiek
      // (samo kliknięcie „budzi” też odtwarzacz na iPhonie dla następnych kroków)
      dropResume()
      resume = () => {
        dropResume()
        a.play().then(speaks, () => undefined)
      }
      document.addEventListener('click', resume, true)
    })
  })
}

/** Otwarcie ust w tej chwili (−1…1) albo null, gdy MiSKa nie mówi. */
export function narratorMouth(): number | null {
  if (state !== 'mowi' || !audio || !track) return null
  return track[Math.floor(audio.currentTime * MOUTH_FPS)] ?? -1
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
export function useNarratorState(): NarratorState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => 'cisza',
  )
}
