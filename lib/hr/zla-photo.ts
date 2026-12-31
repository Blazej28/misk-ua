import { z } from 'zod'
import { assertAiBudget } from '@/lib/ai/budget'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { AI_MODELS } from '@/lib/ai/models'

/** Odczyt zwolnienia lekarskiego e-ZLA (wydruk, zdjęcie albo PDF z PUE) – dane do Kadry → Nieobecności. */

export const ZLA_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
export const ZLA_FILE_MAX = 4 * 1024 * 1024

const MODELS = [process.env.DOCUMENT_AI_MODEL, AI_MODELS.smart, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)

const date = z
  .string()
  .nullish()
  .transform(v => {
    const s = (v ?? '').trim()
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
    if (m) return s
    m = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})$/.exec(s)
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null
  })

export const ZlaOut = z.object({
  pesel: z
    .string()
    .nullish()
    .transform(v => (v ?? '').replace(/\D/g, '') || null)
    .catch(null),
  name: z.string().nullish().catch(null),
  number: z.string().nullish().catch(null),
  from: date.catch(null),
  to: date.catch(null),
  letter: z
    .string()
    .nullish()
    .transform(v => (/^[A-E]$/.test((v ?? '').trim().toUpperCase()) ? (v ?? '').trim().toUpperCase() : null))
    .catch(null),
  hospital_from: date.catch(null),
  hospital_to: date.catch(null),
})
export type ZlaData = z.infer<typeof ZlaOut>

const PROMPT = `Na obrazie / w PDF jest zaświadczenie lekarskie o czasowej niezdolności do pracy (e-ZLA, ZUS ZLA).
Odczytaj dane i odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{"pesel":"11 cyfr ubezpieczonego","name":"Nazwisko Imię","number":"seria i numer zaświadczenia","from":"RRRR-MM-DD niezdolność od","to":"RRRR-MM-DD niezdolność do","letter":"kod literowy A, B, C, D albo E albo null","hospital_from":"RRRR-MM-DD pobyt w szpitalu od albo null","hospital_to":"RRRR-MM-DD albo null"}
Nie zgaduj: pole nieczytelne lub brak – null.`

export async function readZla(opts: { bytes: Uint8Array; mime: string; companyId: string }): Promise<ZlaData | null> {
  const isPdf = opts.mime === 'application/pdf'
  for (const model of MODELS) {
    try {
      await assertAiBudget(opts.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(40_000),
        maxOutputTokens: 1_000,
        messages: [
          {
            role: 'user',
            content: [
              isPdf
                ? { type: 'file', data: opts.bytes, mediaType: 'application/pdf' }
                : { type: 'image', image: opts.bytes, mediaType: opts.mime },
              { type: 'text', text: PROMPT },
            ],
          },
        ],
      })
      await recordAiTokens({ companyId: opts.companyId, source: 'hr-zla-photo', model: String(model), usage })
      const m = text.match(/\{[\s\S]*\}/)
      const parsed = m ? ZlaOut.safeParse(JSON.parse(m[0])) : null
      if (parsed?.success) return parsed.data
    } catch (e) {
      console.error('[zla-photo]', model, e instanceof Error ? e.message : e)
    }
  }
  return null
}
