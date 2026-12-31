import { rowsIn } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { assertAiBudget } from '@/lib/ai/budget'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { synthetic } from './chart'
import { glClient } from './db'
import { loadAccounts } from './ledger'
import { decisionLine, parseAiSuggestion, type Proposal } from './posting-rules'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Podpowiedź konta od AI dla niepewnych propozycji w buforze (pewność < 70):
 * zakupy bez kategorii kosztu i operacje bankowe „do wyjaśnienia” (249).
 * Model dostaje plan kont firmy i opis dokumentu; odpowiedź musi wskazać konto z planu kont.
 * Księgowa zatwierdza (księguje) albo poprawia – poprawka uczy reguły dla dostawcy / kontrahenta.
 */

const MODELS = [process.env.GL_AI_MODEL, AI_MODELS.smart, AI_MODELS.fast].filter(Boolean) as string[]
const MAX = 25
/** Konta, których AI nie proponuje jako „konta decyzji” (rachunek, VAT, rozrachunki z fakturami). */
const SKIP = new Set(['130', '139', '201', '202', '221', '222', '860', '870'])

function itemNames(xml?: string | null): string {
  if (!xml) return ''
  return [...xml.matchAll(/<P_7>([^<]{1,200})<\/P_7>/g)]
    .map(m => m[1].trim())
    .slice(0, 8)
    .join('; ')
}

export async function suggestAccounts(
  companyId: string,
  month: string,
  userId: string,
): Promise<{ checked: number; changed: number; note?: string }> {
  const supabase = createServiceRoleClient()
  const [y, m] = month.split('-').map(Number)
  const from = `${month}-01`
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('gl_entries')
    .select(
      'id, journal, doc_number, doc_date, booking_date, description, counterparty_nip, counterparty_name, source_key, ai_confidence, gl_lines(id, account_number, side, amount, description, settlement_doc)',
    )
    .eq('company_id', companyId)
    .eq('status', 'buffer')
    .gte('booking_date', from)
    .lte('booking_date', to)
    .lt('ai_confidence', 70)
    .limit(200)
  if (error)
    throw new Error(
      /ai_confidence/.test(error.message)
        ? 'Podpowiedzi AI zaczną działać po uruchomieniu skryptu SQL 189-ksiegi-propozycje-ai.sql.'
        : error.message,
    )
  const todo = (data ?? []).filter(e => /^(ksefz|bank):/.test(e.source_key ?? '')).slice(0, MAX)
  if (!todo.length)
    return { checked: 0, changed: 0, note: 'Brak niepewnych propozycji zakupów i wyciągów w buforze tego miesiąca.' }

  const { accounts } = await loadAccounts(companyId)
  const candidates = accounts.filter(a => !SKIP.has(synthetic(a.number)))
  const known = new Set(candidates.map(a => a.number))
  const ksefIds = todo.filter(e => e.source_key!.startsWith('ksefz:')).map(e => e.source_key!.slice(6))
  const { data: inv, error: invErr } = await rowsIn(
    ksefIds,
    part => supabase.from('ksef_imported_invoices').select('id, kpir_category, xml_content').in('id', part),
    { size: 50 },
  )
  if (invErr) throw new Error(invErr.message)
  const invBy = new Map((inv ?? []).map(i => [i.id, i]))

  const docs = todo.map((e, i) => {
    const p = {
      ...e,
      lines: (e.gl_lines ?? []).map(l => ({ ...l, amount: Number(l.amount) })),
    } as unknown as Proposal & { id: string }
    const line = decisionLine(p)
    const i2 = e.source_key!.startsWith('ksefz:') ? invBy.get(e.source_key!.slice(6)) : null
    return {
      n: i + 1,
      entry: e,
      line,
      text: `${i + 1}. ${e.source_key!.startsWith('bank:') ? `Operacja bankowa (${(e.gl_lines ?? []).some(l => synthetic(l.account_number) === '130' && l.side === 'Wn') ? 'wpływ' : 'wydatek'})` : 'Faktura zakupu'} ${e.doc_number}, ${e.counterparty_name ?? 'kontrahent nieznany'}${e.counterparty_nip ? ` (NIP ${e.counterparty_nip})` : ''}, kwota ${Number(line?.amount ?? 0).toFixed(2)} грн, opis: ${e.description}${i2 ? `, pozycje: ${itemNames(i2.xml_content) || 'brak'}` : ''}. Obecne konto: ${line?.account_number ?? '—'}`,
    }
  })
  const prompt =
    'Jesteś doświadczoną księgową w polskiej spółce z o.o. (układ rodzajowy kosztów, zespół 4). Dla każdego dokumentu wybierz JEDNO konto z planu kont, ' +
    'na które powinna trafić kwota zamiast obecnego konta (koszt rodzajowy 40x, rozrachunki 24x, środki trwałe 080, przychody/koszty finansowe 75x, pozostałe 76x itd.). ' +
    'Pewność 0–90 (nie wyżej, to podpowiedź), uzasadnienie po ukraińsku w jednym zdaniu. Gdy nie da się ustalić, zostaw obecne konto z niską pewnością.\n\n' +
    `Plan kont:\n${candidates.map(a => `${a.number} ${a.name}`).join('\n')}\n\nDokumenty:\n${docs.map(d => d.text).join('\n')}\n\n` +
    'Odpowiedz wyłącznie tablicą JSON: [{"n":1,"account":"402","confidence":75,"reason":"…"}]'

  let text = ''
  for (const model of MODELS) {
    try {
      await assertAiBudget(companyId)
      const r = await generateText({
        model,
        abortSignal: AbortSignal.timeout(50_000),
        maxOutputTokens: 3_000,
        messages: [{ role: 'user', content: prompt }],
      })
      await recordAiTokens({ companyId, userId, source: 'gl-ai-suggest', model, usage: r.usage })
      text = r.text
      break
    } catch (e) {
      console.error('[gl-ai-suggest]', model, e instanceof Error ? e.message : e)
    }
  }
  if (!text) throw new Error('AI nie odpowiedziało. Spróbuj ponownie za chwilę.')
  const arr = text.match(/\[[\s\S]*\]/)
  let items: { n?: number }[] = []
  try {
    items = arr ? JSON.parse(arr[0]) : []
  } catch {
    items = []
  }
  const db = glClient(userId, 'ai_suggest')
  let changed = 0
  for (const it of items) {
    const d = docs.find(x => x.n === Number(it.n))
    const s = d && parseAiSuggestion(JSON.stringify(it), known)
    if (!d || !s || !d.line) continue
    const lineId = (d.line as unknown as { id?: string }).id
    if (s.account !== d.line.account_number && lineId) {
      const { error: le } = await db
        .from('gl_lines')
        .update({ account_number: s.account, description: null })
        .eq('id', lineId)
        .eq('entry_id', d.entry.id)
      if (le) continue
      changed++
    }
    await db
      .from('gl_entries')
      .update({ ai_confidence: s.confidence, ai_reason: `AI: ${s.reason || `konto ${s.account}`}` })
      .eq('id', d.entry.id)
      .eq('status', 'buffer')
  }
  return { checked: todo.length, changed }
}
