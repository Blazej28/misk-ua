import { generateText } from '@/lib/ai/private'
import { parsePersonalDoc, PERSONAL_DOC_PROMPT, type DocExtract, type DocKind } from './docs'

const MODEL = process.env.TAX_PDF_MODEL || process.env.BANK_PDF_MODEL || 'anthropic/claude-haiku-5.5'

/** Odczyt PIT-11 / PIT-8C / UPO / zeznania z PDF, zdjęcia albo XML przez model AI (Vercel AI Gateway). */
export async function readPersonalDoc(buf: Uint8Array, mime: string, fallbackKind?: DocKind): Promise<DocExtract> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 90_000)
  try {
    const isText = /xml|text/.test(mime)
    const content = isText
      ? [{ type: 'text' as const, text: `Dokument w formacie XML:\n\n${new TextDecoder().decode(buf).slice(0, 60_000)}\n\n${PERSONAL_DOC_PROMPT}` }]
      : [
          mime.startsWith('image/')
            ? { type: 'image' as const, image: buf, mediaType: mime }
            : { type: 'file' as const, data: buf, mediaType: 'application/pdf' },
          { type: 'text' as const, text: PERSONAL_DOC_PROMPT },
        ]
    const { text } = await generateText({
      model: MODEL,
      abortSignal: controller.signal,
      maxOutputTokens: 2_000,
      messages: [{ role: 'user', content }],
    })
    return parsePersonalDoc(text, fallbackKind)
  } finally {
    clearTimeout(timer)
  }
}
