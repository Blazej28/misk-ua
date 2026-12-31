import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { aiBudgetExceeded } from '@/lib/ai/budget'
import { AI_MODELS } from '@/lib/ai/models'
import { pdfPlainText } from '@/lib/pdf/text'
import { maskPesel } from '@/lib/security/pii'
import { MIGRATION_ITEMS } from './checklist'
import { defaultAction, type Recognition } from './recognize'

/**
 * Panel Bomba: gdy nazwa i początek pliku nie mówią, co to jest (PDF, skan, zdjęcie), pytamy AI,
 * do której pozycji checklisty przeniesienia danych pasuje plik. Model dostaje tekst (PESEL zamaskowany)
 * albo samo zdjęcie; nic nie jest zapisywane poza odpowiedzią.
 */

const MODEL = process.env.DOCUMENT_AI_MODEL || AI_MODELS.fast
const MAX_IMAGE = 8 * 1024 * 1024
const IMAGES = ['image/jpeg', 'image/png', 'image/webp']

function prompt(): string {
  const list = MIGRATION_ITEMS.map(i => `- ${i.key}: ${i.title}`).join('\n')
  return `Biuro rachunkowe przejmuje klienta od poprzedniego biura i wgrywa jego dokumenty. Rozpoznaj, czym jest ten plik i do której pozycji listy pasuje:
${list}
- other: nic z powyższych

Odpowiedz tylko JSON: {"item":"<klucz z listy>","label":"<co to jest, krótko po ukraińsku, np. Поліс ОСЦПВ автомобіля, Зарплатна відомість за березень 2026>","confidence":0..1}`
}

export function parseAiAnswer(text: string): { item: string | null; label: string; confidence: number } | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const j = JSON.parse(m[0]) as { item?: unknown; label?: unknown; confidence?: unknown }
    const item = typeof j.item === 'string' && MIGRATION_ITEMS.some(i => i.key === j.item) ? j.item : null
    const label = typeof j.label === 'string' ? j.label.trim().slice(0, 120) : ''
    const confidence = typeof j.confidence === 'number' ? Math.max(0, Math.min(1, j.confidence)) : 0
    if (!label && !item) return null
    return { item, label, confidence }
  } catch {
    return null
  }
}

export async function recognizeWithAi(o: {
  companyId: string
  bytes: Uint8Array
  mime: string
  /** Tekst pliku, gdy już go mamy (CSV, XML) */
  text?: string | null
}): Promise<Recognition | null> {
  try {
    let text = o.text && o.text.trim().length > 40 ? o.text : null
    if (!text && o.mime === 'application/pdf') text = await pdfPlainText(o.bytes, 3).catch(() => null)
    const image = !text && IMAGES.includes(o.mime) && o.bytes.length <= MAX_IMAGE
    if (!text?.trim() && !image) return null
    if (await aiBudgetExceeded(o.companyId)) return null
    const { text: answer, usage } = await generateText({
      model: MODEL,
      abortSignal: AbortSignal.timeout(30_000),
      maxOutputTokens: 300,
      messages: [
        {
          role: 'user',
          content: text
            ? [{ type: 'text', text: `${prompt()}\n\nTreść pliku:\n\n${maskPesel(text.slice(0, 12_000))}` }]
            : [
                { type: 'image', image: o.bytes, mediaType: o.mime },
                { type: 'text', text: prompt() },
              ],
        },
      ],
    })
    await recordAiTokens({ companyId: o.companyId, source: 'documents', model: MODEL, usage })
    const a = parseAiAnswer(answer)
    if (!a) return null
    const confident = !!a.item && a.confidence >= 0.6
    return {
      label: a.label || 'Документ',
      itemKey: confident ? a.item : null,
      action: defaultAction(confident ? a.item : null),
      confident,
    }
  } catch {
    return null
  }
}
