import crypto from 'crypto'
import { assertAiBudget } from '@/lib/ai/budget'
import { z } from 'zod'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Historia ubezpieczeń pracownika (okres wyczekiwania przy L4): okresy ubezpieczenia chorobowego odczytane
 * z wydruku z eZUS („Dane z konta ubezpieczonego”) albo ze świadectw pracy. Plik nie jest zapisywany – tylko okresy.
 */

export const HISTORY_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
export const HISTORY_FILE_MAX = 4 * 1024 * 1024
export const HISTORY_LINK_DAYS = 30
export const newHistoryToken = () => crypto.randomBytes(24).toString('base64url')

const MODELS = [process.env.DOCUMENT_AI_MODEL, AI_MODELS.smart, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)

const date = z
  .string()
  .nullish()
  .transform(v => {
    const s = (v ?? '').trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
    const m = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})$/.exec(s)
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null
  })

const Out = z.object({
  periods: z
    .array(z.object({ from: date.catch(null), to: date.catch(null), payer: z.string().nullish().catch(null) }))
    .catch([]),
})

export interface InsurancePeriod {
  from: string
  to: string | null
  payer: string | null
}

const PROMPT = `Na obrazie / w PDF jest wydruk z eZUS (dane z konta ubezpieczonego, okresy ubezpieczeń) albo świadectwo pracy.
Wypisz okresy, w których osoba podlegała ubezpieczeniu chorobowemu (z eZUS: okresy z ubezpieczeniem chorobowym; ze świadectwa pracy: okres zatrudnienia na umowie o pracę).
Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{"periods":[{"from":"RRRR-MM-DD","to":"RRRR-MM-DD albo null, gdy trwa","payer":"nazwa płatnika / pracodawcy albo null"}]}
Nie zgaduj: nieczytelny okres pomiń.`

/** Porządkuje okresy: poprawne daty, od ≤ do, bez duplikatów, od najstarszego. */
export function cleanPeriods(
  list: { from: string | null; to: string | null; payer?: string | null }[],
): InsurancePeriod[] {
  const seen = new Set<string>()
  const out: InsurancePeriod[] = []
  for (const p of list) {
    if (!p.from || (p.to && p.to < p.from)) continue
    const key = `${p.from}|${p.to ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ from: p.from, to: p.to ?? null, payer: p.payer?.trim().slice(0, 120) || null })
  }
  return out.sort((a, b) => a.from.localeCompare(b.from))
}

export async function readInsuranceHistory(opts: {
  bytes: Uint8Array
  mime: string
  companyId: string
}): Promise<InsurancePeriod[] | null> {
  const isPdf = opts.mime === 'application/pdf'
  for (const model of MODELS) {
    try {
      await assertAiBudget(opts.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(50_000),
        maxOutputTokens: 3_000,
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
      await recordAiTokens({ companyId: opts.companyId, source: 'hr-insurance-history', model: String(model), usage })
      const m = text.match(/\{[\s\S]*\}/)
      const parsed = m ? Out.safeParse(JSON.parse(m[0])) : null
      if (parsed?.success) return cleanPeriods(parsed.data.periods)
    } catch (e) {
      console.error('[insurance-history]', model, e instanceof Error ? e.message : e)
    }
  }
  return null
}

export function historyRequestMessage(p: { company: string; employee: string; url: string; days: number }): string {
  return [
    `Dzień dobry${p.employee ? ` ${p.employee}` : ''},`,
    '',
    `${p.company} prosi o historię Pani/Pana ubezpieczeń – raz, żeby przy zwolnieniu lekarskim od razu wiedzieć, od kiedy należy się wynagrodzenie chorobowe (okres wyczekiwania), bez szukania świadectw pracy w innych firmach.`,
    '',
    'Najprościej: zaloguj się na eZUS (PUE ZUS), pobierz „Dane z konta ubezpieczonego” (okresy ubezpieczeń) jako PDF i wgraj go pod linkiem. Może być też zdjęcie świadectw pracy.',
    `Link (ważny ${p.days} dni): ${p.url}`,
    '',
    'Przekazanie jest dobrowolne. Zapisujemy tylko okresy ubezpieczenia, plik nie jest przechowywany.',
  ].join('\n')
}
