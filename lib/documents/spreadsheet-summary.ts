import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { recordAiTokens } from '@/lib/billing/usage'
import { maskPesel } from '@/lib/security/pii'
import { spreadsheetText } from './spreadsheet-text'
import { AI_MODELS } from '@/lib/ai/models'

const MODEL = process.env.DOCUMENT_AI_MODEL || AI_MODELS.fast

/**
 * Krótki opis arkusza (Excel/CSV) od AI: co to za zestawienie, okres, liczba pozycji, sumy kwot.
 * Plik nie trafia do Zakupów ani księgowania – to tylko podpowiedź przy dokumencie. Null, gdy nie da się odczytać.
 */
export async function summarizeSpreadsheet(o: {
  bytes: Uint8Array
  mime: string
  fileName: string
  companyId: string
}): Promise<string | null> {
  const text = spreadsheetText(o.bytes, o.mime)
  if (!text || text.replace(/\s|#|Arkusz:/g, '').length < 5) return null
  try {
    await assertAiBudget(o.companyId)
    const { text: out, usage } = await generateText({
      model: MODEL,
      abortSignal: AbortSignal.timeout(45_000),
      maxOutputTokens: 400,
      messages: [
        {
          role: 'user',
          content: `Plik „${o.fileName}” przysłany do biura rachunkowego. Opisz po ukraińsku w 2–4 krótkich zdaniach, bez wstępu: jakie to zestawienie (np. wykaz przychodów, lista faktur, wyciąg), za jaki okres, ile ma pozycji i jakie są łączne kwoty (podaj sumy tylko wtedy, gdy wynikają wprost z danych, np. wiersz „Razem”; inaczej napisz, że sumy nie policzono). Niczego nie zmyślaj.\n\nZawartość (kolumny rozdzielone tabulatorem):\n\n${maskPesel(text)}`,
        },
      ],
    })
    await recordAiTokens({ companyId: o.companyId, source: 'documents', model: MODEL, usage })
    const s = out.trim().replace(/\s+\n/g, '\n')
    return s ? s.slice(0, 1500) : null
  } catch (e) {
    console.error('[spreadsheet-summary]', (e as Error).message)
    return null
  }
}
