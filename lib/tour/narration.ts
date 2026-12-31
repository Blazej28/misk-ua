/**
 * Głos MiSKi w samouczkach: tekst do przeczytania i numer nagrania.
 *
 * Każdy tekst jest nagrywany RAZ (sam: /api/cron/glos-samouczkow, albo w panelu /nimda/glos-samouczkow; głos MiSKi z ElevenLabs), a potem wszyscy
 * słyszą gotowy plik mp3 z /api/public/glos-samouczka/<numer>. Numer wynika z treści, więc zmiana tekstu kroku
 * daje nowy numer: stare nagranie przestaje być używane, a panel pokazuje, że trzeba dograć nowe.
 *
 * Plik czysty (bez React i serwera). Lista wszystkich nagrań: lib/tour/narration-clips.ts.
 */

/** Tekst z ekranu → tekst do czytania na głos (skróty i znaki, które lektor czyta źle). */
export function narrationText(text: string): string {
  return text
    .replace(/„\+ Nowy”/g, 'plus Nowy')
    .replace(/„\+”/g, 'plusem')
    .replace(/[„”"]/g, '')
    .replace(/\s*→\s*/g, ', ')
    .replace(/\b1\.02\.2026\b/g, '1 lutego 2026')
    .replace(/\bnp\.\s/g, 'na przykład ')
    .replace(/\bPIT-(\d+)/g, 'PIT $1')
    .replace(/\be-(?=[A-ZŁŚa-ząćęłńóśźż])/g, 'e ')
    .replace(/\bKSeF/g, 'Ksef')
    .replace(/\bMiSK/g, 'Misk')
    .replace(/\bMiSCe\b/g, 'Misce')
    .replace(/\s+–\s+/g, ', ')
    .replace(/…/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim()
}

/** Tekst kroku samouczka w programie: tytuł i opis, tak jak na karcie. */
export function stepNarration(step: { title: string; body: string }): string {
  const title = step.title.trim()
  return narrationText(`${title}${/[.!?]$/.test(title) ? '' : '.'} ${step.body}`)
}

/** Numer nagrania (16 znaków szesnastkowych) z tekstu do czytania. */
export function clipId(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0')
  return hex(b) + hex(a)
}

export const CLIP_ID_RE = /^[0-9a-f]{16}$/

export const clipUrl = (text: string) => `/api/public/glos-samouczka/${clipId(text)}`

/* ───────────── ruch ust z nagrania ───────────── */

export const MOUTH_FPS = 50

/**
 * Otwarcie ust w kolejnych 1/50 s nagrania: −1 zamknięte (cisza), 1 szeroko (głośna samogłoska).
 * Liczone z głośności, względem najgłośniejszych miejsc tego nagrania.
 */
export function mouthTrack(samples: Float32Array, sampleRate: number): Float32Array {
  const hop = Math.max(1, Math.round(sampleRate / MOUTH_FPS))
  const n = Math.ceil(samples.length / hop)
  const rms = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let sum = 0
    const end = Math.min(samples.length, (i + 1) * hop)
    for (let j = i * hop; j < end; j++) sum += samples[j] * samples[j]
    rms[i] = Math.sqrt(sum / Math.max(1, end - i * hop))
  }
  const loud = [...rms].sort((x, y) => x - y)[Math.floor(n * 0.95)] || 0
  const out = new Float32Array(n).fill(-1)
  if (loud < 1e-4) return out
  let prev = -1
  for (let i = 0; i < n; i++) {
    const level = Math.min(1, rms[i] / loud)
    const target = level < 0.06 ? -1 : -0.75 + 1.6 * Math.pow(level, 0.8)
    // usta otwierają się szybko, zamykają trochę wolniej
    prev += (target - prev) * (target > prev ? 0.7 : 0.45)
    out[i] = Math.max(-1, Math.min(1, prev))
  }
  return out
}
