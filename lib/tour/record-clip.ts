import { createHash } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { elevenLabsSpeech, type elevenLabsConfig } from '@/lib/si-msk/elevenlabs'
import type { NarrationClip } from '@/lib/tour/narration-clips'
import { recordedClips, saveClip } from '@/lib/tour/narration-store'

/**
 * Nagrania samouczków: jedna płatna synteza na tekst, głos i model (migracja 495). Zajęcie nagrania i rezerwacja
 * dziennego limitu to jedna operacja w bazie, wspólna dla automatu i panelu. Gdy baza nie odpowiada, nie nagrywamy.
 */

/** Limit na dobę dla automatu i panelu razem: dwa pełne nagrania wszystkich tekstów z zapasem. */
export const DAY_CALLS = 500
export const DAY_CHARS = 200_000
/** Dłużej niż synteza (20 s) i zapis pliku; po nieudanej próbie tyle samo czekamy z następną. */
const LEASE_SECONDS = 15 * 60

type Config = NonNullable<ReturnType<typeof elevenLabsConfig>>

/** Skrót głosu i modelu: zmiana któregokolwiek oznacza, że teksty trzeba nagrać od nowa. */
export const voiceKey = (cfg: Pick<Config, 'voiceId' | 'model'>) =>
  createHash('sha256').update(`${cfg.voiceId}|${cfg.model}|mp3_44100_128`).digest('hex').slice(0, 16)

interface Row {
  clip_id: string
  voice_key: string | null
  claimed_key: string | null
  claimed_at: string | null
}

/**
 * Teksty nagrane bieżącym głosem i modelem, z datą. adopt – pliki, których rejestr jeszcze nie zna: sprzed migracji 495
 * albo zapisane tuż przed przerwaniem przebiegu. Są dobre i nie płacimy za nie drugi raz.
 */
export async function currentClips(cfg: Config | null): Promise<{ have: Map<string, string>; adopt: string[] }> {
  const files = await recordedClips()
  if (!cfg) return { have: files, adopt: [] }
  const key = voiceKey(cfg)
  const db = createServiceRoleClient()
  const rows = new Map(
    (
      await fetchAll<Row>((from, to) =>
        db
          .from('tutorial_voice_clips')
          .select('clip_id, voice_key, claimed_key, claimed_at')
          .order('clip_id')
          .range(from, to),
      )
    ).map(r => [r.clip_id, r]),
  )
  const have = new Map<string, string>()
  const adopt: string[] = []
  for (const [id, at] of files) {
    const r = rows.get(id)
    if (r?.voice_key === key) {
      have.set(id, at)
      continue
    }
    const savedByClaim = r?.claimed_key === key && !!r.claimed_at && Date.parse(at) >= Date.parse(r.claimed_at)
    if (!r || savedByClaim) {
      have.set(id, at)
      adopt.push(id)
    }
  }
  return { have, adopt }
}

/** Wpisuje do rejestru istniejące pliki (zobacz currentClips). */
export async function adoptClips(cfg: Config, ids: string[], have: Map<string, string>) {
  if (!ids.length) return
  const { error } = await createServiceRoleClient()
    .from('tutorial_voice_clips')
    .upsert(
      ids.map(id => ({ clip_id: id, voice_key: voiceKey(cfg), recorded_at: have.get(id) })),
      { onConflict: 'clip_id' },
    )
  if (error) throw new Error(`Rejestr nagrań: ${error.message}`)
}

export type RecordResult = 'recorded' | 'exists' | 'busy' | 'limit' | 'speech' | 'storage' | 'unavailable'

/** Nagrywa jeden tekst. force – świadome „Nagraj jeszcze raz” z panelu (też liczy się do limitu). */
export async function recordClip(cfg: Config, clip: NarrationClip, force = false): Promise<RecordResult> {
  const db = createServiceRoleClient()
  const key = voiceKey(cfg)
  const { data, error } = await db.rpc('misk_tutorial_voice_claim', {
    p_clip: clip.id,
    p_voice_key: key,
    p_chars: clip.text.length,
    p_day_chars: DAY_CHARS,
    p_day_calls: DAY_CALLS,
    p_lease_seconds: LEASE_SECONDS,
    p_force: force,
  })
  if (error) {
    console.error('[glos-samouczkow] limit:', error.message)
    return 'unavailable'
  }
  if (data === 'recorded') return 'exists'
  if (data !== 'claimed') return data === 'limit' ? 'limit' : 'busy'
  const speech = await elevenLabsSpeech(cfg, clip.text)
  if (!speech) return 'speech'
  // Za nagranie już zapłacono, więc chwilowy błąd magazynu nie może go zmarnować
  for (let i = 0; ; i++) {
    try {
      await saveClip(clip.id, speech.audio)
      break
    } catch (e) {
      console.error('[glos-samouczkow] zapis pliku:', (e as Error).message)
      if (i >= 2) return 'storage'
    }
  }
  const { error: doneErr } = await db
    .from('tutorial_voice_clips')
    .update({ voice_key: key, recorded_at: new Date().toISOString(), lease_until: null })
    .eq('clip_id', clip.id)
  // Plik jest zapisany po zajęciu, więc currentClips rozpozna go przy następnym przebiegu
  if (doneErr) console.error('[glos-samouczkow] rejestr:', doneErr.message)
  return 'recorded'
}
