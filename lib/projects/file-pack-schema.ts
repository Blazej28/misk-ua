/**
 * Schemat zod odpowiedzi modelu w „Projekcie z maila”. Osobny plik, bo biblioteka zod jest potrzebna tylko na serwerze,
 * a moduł obok importują ekrany w przeglądarce (tam tylko typy: `import type`).
 */
import { z } from 'zod'

const str = (max: number) =>
  z
    .string()
    .nullish()
    .transform(v => (v ?? '').trim().slice(0, max) || null)

/** Odpowiedź modelu (JSON). Wszystko opcjonalne – model nie zawsze znajdzie dane. */
export const PackAi = z.object({
  summary: str(1500),
  sender: str(300),
  project: z
    .object({
      name: str(200),
      kind: str(20),
      buyer_name: str(300),
      investor: str(300),
      site_address: str(300),
      country: str(60),
      start_date: str(10),
      end_date: str(10),
      offer_due_date: str(10),
      reference: str(200),
      contact: str(300),
    })
    .nullish(),
  files: z
    .array(
      z.object({
        index: z.coerce.number().int(),
        kind: str(40),
        title: str(200),
        description: str(600),
      }),
    )
    .nullish(),
  next_step: str(400),
})
export type PackAiRaw = z.infer<typeof PackAi>

/** JSON z odpowiedzi modelu (czasem w bloku ```json). */
export function parsePackAi(text: string): PackAiRaw | null {
  const m = /\{[\s\S]*\}/.exec(text.replace(/```(?:json)?/g, ''))
  if (!m) return null
  try {
    const r = PackAi.safeParse(JSON.parse(m[0]))
    return r.success ? r.data : null
  } catch {
    return null
  }
}
