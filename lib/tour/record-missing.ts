import { elevenLabsConfig, elevenLabsVoiceName } from '@/lib/si-msk/elevenlabs'
import { NARRATION_CLIPS } from '@/lib/tour/narration-clips'
import { adoptClips, currentClips, recordClip, type RecordResult } from '@/lib/tour/record-clip'

const STOP: Partial<Record<RecordResult, string>> = {
  limit: 'dzienny limit nagrań samouczków',
  speech: 'ElevenLabs nie nagrał tekstu samouczka',
  storage: 'nie udało się zapisać nagrania samouczka',
  unavailable: 'baza nie potwierdziła limitu nagrań',
}

/**
 * Nagrywa głosem MiSKi teksty samouczków, które nie mają nagrania bieżącym głosem i modelem (lista NARRATION_CLIPS),
 * każdy jeden raz. Gdy wszystko jest nagrane, tylko sprawdza listę i niczego nie wysyła do ElevenLabs.
 * Pierwszy błąd kończy przebieg (problem z kontem, limitem albo magazynem plików) – resztę dogra następny.
 */
export async function recordMissingClips(deadline: number) {
  const cfg = elevenLabsConfig()
  if (!cfg) return { skipped: 'głos ElevenLabs nie jest ustawiony' }
  const { have, adopt } = await currentClips(cfg)
  await adoptClips(cfg, adopt, have)
  const missing = NARRATION_CLIPS.filter(c => !have.has(c.id))
  let recorded = 0
  let left = missing.length
  let error: string | undefined
  for (const clip of missing) {
    if (Date.now() >= deadline) break
    const r = await recordClip(cfg, clip)
    error = STOP[r]
    if (error) break
    if (r === 'recorded') recorded++
    if (r !== 'busy') left--
  }
  if (recorded) {
    const voice = await elevenLabsVoiceName(cfg)
    console.info(`[glos-samouczkow] nagrano ${recorded}, zostało ${left}, głos: ${voice ?? 'nazwa nieznana'}`)
  }
  return { recorded, left, ...(error ? { error } : {}) }
}
