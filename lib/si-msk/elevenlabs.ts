/**
 * Głos MiSKi z ElevenLabs (zamiana odpowiedzi na mowę). Działa, gdy w Vercelu są oba ustawienia:
 * ELEVENLABS_API_KEY (klucz z uprawnieniami „Text to Speech” i „History”) i ELEVENLABS_VOICE_ID (wybrany głos).
 * ELEVENLABS_MODEL jest opcjonalny.
 */
import { VOICE_LOCALE } from '@/lib/voice/voice-locale'

const API = 'https://api.elevenlabs.io/v1'
const DEFAULT_MODEL = 'eleven_v4_turbo'
const TIMEOUT_MS = 20_000

export function elevenLabsConfig(env: Record<string, string | undefined> = process.env) {
  const key = env.ELEVENLABS_API_KEY?.trim()
  const voiceId = env.ELEVENLABS_VOICE_ID?.trim()
  if (!key || !voiceId) return null
  return { key, voiceId, model: env.ELEVENLABS_MODEL?.trim() || DEFAULT_MODEL }
}

/** Numer PESEL nie trafia do dostawcy głosu (zostaje na ekranie). */
export function withoutPesel(text: string) {
  return text.replace(/(?<!\d)\d{11}(?!\d)/g, '[PESEL na ekranie]')
}

type Config = NonNullable<ReturnType<typeof elevenLabsConfig>>
export type ElevenLabsSpeech = { audio: ArrayBuffer; text: string; requestId: string | null; historyId: string | null }

/** Tekst → mp3; null przy błędzie (wtedy trasa używa głosu zapasowego). */
export async function elevenLabsSpeech(cfg: Config, rawText: string): Promise<ElevenLabsSpeech | null> {
  const text = withoutPesel(rawText)
  try {
    const r = await fetch(`${API}/text-to-speech/${encodeURIComponent(cfg.voiceId)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': cfg.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        model_id: cfg.model,
        // modele multilingual_v2 nie przyjmują language_code
        ...(cfg.model.includes('multilingual_v2') ? {} : { language_code: VOICE_LOCALE.lang }),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!r.ok) {
      console.error('[miska-tts] elevenlabs', r.status, (await r.text().catch(() => '')).slice(0, 300))
      return null
    }
    const audio = await r.arrayBuffer()
    if (!audio.byteLength) return null
    return { audio, text, requestId: r.headers.get('request-id'), historyId: r.headers.get('history-item-id') }
  } catch (e) {
    console.error('[miska-tts] elevenlabs', e)
    return null
  }
}

/** Nazwa ustawionego głosu (np. „Wanda”) z ostatniego wpisu historii konta – klucz ma prawo tylko do mowy i historii. */
export async function elevenLabsVoiceName(cfg: Config): Promise<string | null> {
  try {
    const r = await fetch(`${API}/history?page_size=1&voice_id=${encodeURIComponent(cfg.voiceId)}`, {
      headers: { 'xi-api-key': cfg.key },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!r.ok) return null
    const { history = [] } = (await r.json()) as { history?: Array<{ voice_name?: string | null }> }
    return history[0]?.voice_name?.trim() || null
  } catch {
    return null
  }
}

/** Wpis pojawia się w historii ElevenLabs z opóźnieniem (22.12.2026: usuwanie od razu po odczycie → 404), stąd ponowne próby. */
const HISTORY_DELAYS_MS = [2_000, 5_000, 10_000, 20_000]

/**
 * Usuwa odczyt (tekst i nagranie) z historii konta ElevenLabs po wygenerowaniu – tak obiecuje polityka
 * prywatności. Gdy numer z odpowiedzi nie działa albo go nie ma, szukamy wpisu wśród ostatnich wpisów historii.
 */
export async function deleteElevenLabsHistory(
  cfg: Config,
  s: Omit<ElevenLabsSpeech, 'audio'>,
  delays: readonly number[] = HISTORY_DELAYS_MS,
): Promise<boolean> {
  let last = ''
  for (const ms of delays) {
    await new Promise(r => setTimeout(r, ms))
    try {
      if (s.historyId) {
        last = await deleteItem(cfg, s.historyId)
        if (!last) return true
      }
      const found = await findItem(cfg, s)
      if (!found) last ||= 'nie znaleziono wpisu w historii'
      else if (found !== s.historyId) {
        last = await deleteItem(cfg, found)
        if (!last) return true
      }
    } catch (e) {
      last = String(e)
    }
  }
  console.error('[miska-tts] elevenlabs: odczyt został w historii konta:', last)
  return false
}

/** '' = usunięte, inaczej opis błędu. */
async function deleteItem(cfg: Config, id: string): Promise<string> {
  const r = await fetch(`${API}/history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'xi-api-key': cfg.key },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  return r.ok ? '' : `usuwanie: ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`
}

async function findItem(cfg: Config, s: Omit<ElevenLabsSpeech, 'audio'>): Promise<string | null> {
  const r = await fetch(`${API}/history?page_size=100&voice_id=${encodeURIComponent(cfg.voiceId)}`, {
    headers: { 'xi-api-key': cfg.key },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!r.ok) throw new Error(`lista historii: ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`)
  const { history = [] } = (await r.json()) as {
    history?: Array<{ history_item_id: string; request_id?: string | null; text?: string | null }>
  }
  return (
    history.find(h => (s.requestId && h.request_id ? h.request_id === s.requestId : h.text === s.text))
      ?.history_item_id ?? null
  )
}

/** Czy ElevenLabs przyjmuje nasz klucz (strażnik kluczy, lib/keys): odczyt konta, bez generowania mowy i bez kosztu. */
export async function elevenLabsKeyStatus(key: string): Promise<'ok' | 'rejected' | 'unknown'> {
  const res = await fetch(`${API}/user`, {
    headers: { 'xi-api-key': key },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (res.ok) return 'ok'
  // Klucz z ograniczonymi uprawnieniami też daje 401, ale z innym powodem
  const body = await res.text().catch(() => '')
  if (/missing_permissions/.test(body)) return 'ok'
  return /invalid_api_key/.test(body) ? 'rejected' : 'unknown'
}
