import { z } from 'zod'
import { assertAiBudget } from '@/lib/ai/budget'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { parseAmount } from './status'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Odczyt salda płatnika z wydruku / zrzutu ekranu eZUS („Stan rozliczeń”, „Informacja o stanie konta”,
 * „Salda”, zaświadczenie o niezaleganiu). Wynik księgowa sprawdza przed zapisem.
 */

export const ZUS_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
export const ZUS_FILE_MAX = 4 * 1024 * 1024

const MODELS = [process.env.DOCUMENT_AI_MODEL, AI_MODELS.smart, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)

const AiOut = z.object({
  is_zus: z.boolean().catch(true),
  as_of: z.string().nullish().catch(null),
  payer_name: z.string().nullish().catch(null),
  nip: z.string().nullish().catch(null),
  arrears: z.unknown().optional(),
  overpayment: z.unknown().optional(),
  no_arrears_certificate: z.boolean().nullish().catch(null),
  note: z.string().nullish().catch(null),
})

const PROMPT = `Jesteś księgową. Na obrazie / w PDF jest dokument z ZUS (eZUS: „Stan rozliczeń”, „Salda”, informacja o stanie konta płatnika albo zaświadczenie o niezaleganiu / zaleganiu w opłacaniu składek).
Odczytaj stan konta płatnika na dzień dokumentu. Zaległość = suma należności do zapłaty po terminie (wszystkie fundusze: ubezpieczenia społeczne, zdrowotne, FP/FS, FGŚP, FEP, odsetki i opłaty). Nadpłata = suma nadpłat.
Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{"is_zus":true,"as_of":"YYYY-MM-DD (data stanu albo wydruku)","payer_name":"nazwa płatnika","nip":"NIP bez kresek","arrears":0.00,"overpayment":0.00,"no_arrears_certificate":null,"note":"krótko po polsku, np. które fundusze mają zaległość"}
- zaświadczenie o niezaleganiu: arrears 0 i "no_arrears_certificate": true; zaświadczenie o zaleganiu: kwota zaległości, false,
- gdy dokument nie jest z ZUS: "is_zus": false,
- nie zgaduj: nieczytelna kwota = null.`

export interface BalanceRead {
  ok: boolean
  note: string
  as_of: string | null
  payer_name: string | null
  nip: string | null
  arrears: number | null
  overpayment: number | null
}

const isoDate = (v: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((v ?? '').trim())
  return m && !Number.isNaN(Date.parse(`${m[0]}T12:00:00Z`)) ? m[0] : null
}

/** Odpowiedź AI → odczyt do formularza (eksport do testów). */
export function toBalanceRead(raw: unknown): BalanceRead | null {
  const p = AiOut.safeParse(raw)
  if (!p.success) return null
  const d = p.data
  if (!d.is_zus)
    return {
      ok: false,
      note: 'To nie wygląda na dokument z ZUS (stan rozliczeń albo zaświadczenie).',
      as_of: null,
      payer_name: null,
      nip: null,
      arrears: null,
      overpayment: null,
    }
  return {
    ok: true,
    note: d.note?.slice(0, 300) ?? '',
    as_of: isoDate(d.as_of),
    payer_name: d.payer_name?.slice(0, 200) ?? null,
    nip: (d.nip ?? '').replace(/\D/g, '').slice(0, 10) || null,
    arrears: d.no_arrears_certificate === true ? 0 : parseAmount(d.arrears),
    overpayment: parseAmount(d.overpayment) ?? (d.no_arrears_certificate === true ? 0 : null),
  }
}

export async function readZusBalanceFile(opts: {
  bytes: Uint8Array
  mime: string
  companyId: string
}): Promise<BalanceRead> {
  const isPdf = opts.mime === 'application/pdf'
  for (const model of MODELS) {
    try {
      await assertAiBudget(opts.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(50_000),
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
      await recordAiTokens({ companyId: opts.companyId, source: 'zus-balance', model: String(model), usage })
      const m = text.match(/\{[\s\S]*\}/)
      const read = m ? toBalanceRead(JSON.parse(m[0])) : null
      if (read) return read
    } catch (e) {
      console.error('[zus-balance]', model, e instanceof Error ? e.message : e)
    }
  }
  return {
    ok: false,
    note: 'Nie udało się odczytać dokumentu. Wgraj wyraźniejszy wydruk albo wpisz saldo ręcznie.',
    as_of: null,
    payer_name: null,
    nip: null,
    arrears: null,
    overpayment: null,
  }
}
