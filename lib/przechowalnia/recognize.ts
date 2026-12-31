import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { recordAiTokens } from '@/lib/billing/usage'
import { EMPTY_READING, cleanReading, mergeReadings, readingPrompt, type TireReading } from './reading'
import { AI_MODELS } from '@/lib/ai/models'

/** Rozpoznawanie opon ze zdjęć (AI z obrazem): producent, model, rozmiar, DOT, sezon, bieżnik, stan, felgi. */

export const RECOGNIZE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const RECOGNIZE_MAX_BYTES = 8 * 1024 * 1024
export const RECOGNIZE_MAX_PHOTOS = 4

const MODELS = [process.env.DOCUMENT_AI_MODEL, AI_MODELS.smart, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)

export interface TireImage {
  bytes: Uint8Array
  mime: string
}

/** Wszystkie zdjęcia naraz w jednym zapytaniu (bok opony, bieżnik, felga – razem dają pełny opis). */
export async function recognizeTires(opts: {
  images: TireImage[]
  companyId: string
  caption?: string | null
}): Promise<TireReading | null> {
  const images = opts.images
    .filter(
      i => RECOGNIZE_TYPES.includes(i.mime) && i.bytes.byteLength > 0 && i.bytes.byteLength <= RECOGNIZE_MAX_BYTES,
    )
    .slice(0, RECOGNIZE_MAX_PHOTOS)
  if (!images.length) return null
  for (const model of MODELS) {
    try {
      await assertAiBudget(opts.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(45_000),
        maxOutputTokens: 1_200,
        messages: [
          {
            role: 'user',
            content: [
              ...images.map(i => ({ type: 'image' as const, image: i.bytes, mediaType: i.mime })),
              { type: 'text' as const, text: readingPrompt(opts.caption) },
            ],
          },
        ],
      })
      await recordAiTokens({ companyId: opts.companyId, source: 'tire-photo', model: String(model), usage }).catch(
        () => {},
      )
      const m = text.match(/\{[\s\S]*\}/)
      if (!m) continue
      return mergeReadings([cleanReading(JSON.parse(m[0]))])
    } catch (e) {
      console.error('[przechowalnia/recognize]', model, e instanceof Error ? e.message : e)
    }
  }
  return null
}

export { EMPTY_READING }
