import { generateText } from '@/lib/ai/private'
import { parseTaxInfoLines, TAX_INFO_PROMPT, type TaxInfo } from './info-pdf'

const MODEL = process.env.TAX_PDF_MODEL || process.env.BANK_PDF_MODEL || 'anthropic/claude-haiku-5.5'

/** Odczytuje informację podatkową z PDF przez model AI (Vercel AI Gateway). */
export async function readTaxInfoPdf(buf: Uint8Array): Promise<TaxInfo> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 120_000)
  try {
    const { text } = await generateText({
      model: MODEL,
      abortSignal: controller.signal,
      maxOutputTokens: 4_000,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'file', data: buf, mediaType: 'application/pdf' },
            { type: 'text', text: TAX_INFO_PROMPT },
          ],
        },
      ],
    })
    return parseTaxInfoLines(text)
  } finally {
    clearTimeout(timer)
  }
}
