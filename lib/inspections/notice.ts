import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { recordAiTokens } from '@/lib/billing/usage'
import { cleanNoticeProposal, detectTemplate, parsePeriod, type NoticeProposal } from './core'
import { FALLBACK_KIND, IS, ITEMS, PERIOD_WORDS, TEMPLATES } from './texts'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Kontrola z urzędu – odczyt pisma albo maila o kontroli (zawiadomienie o zamiarze wszczęcia kontroli, wezwanie,
 * upoważnienie). AI rozpoznaje rodzaj (szablon), okres, termin i dokumenty, o które prosi urząd.
 * Bez AI (błąd, brak odpowiedzi) – rozpoznanie po słowach z tekstu. Plik identyczny w PL, SK i UA.
 */

const MODEL = process.env.DOCUMENT_AI_MODEL || AI_MODELS.fast
export const NOTICE_MAX_BYTES = 15 * 1024 * 1024

function prompt(today: string): string {
  const kinds = TEMPLATES.map(t => `- "${t.key}": ${t.label} (${t.authority})`).join('\n')
  const items = Object.values(ITEMS)
    .map(i => `- "${i.key}": ${i.label}`)
    .join('\n')
  return `To jest pismo albo mail urzędu (kraj: ${IS.aiCountry}) o kontroli w firmie. Dzisiaj jest ${today}.
Odczytaj je i odpowiedz WYŁĄCZNIE JSON:
{"kind":"<klucz rodzaju>","title":"<krótka nazwa kontroli w języku pisma>","authority":"<nazwa urzędu z pisma>","period_from":"RRRR-MM-DD","period_to":"RRRR-MM-DD","deadline":"RRRR-MM-DD albo null","summary":"<2-4 zdania: czego dotyczy kontrola, od kiedy, co trzeba zrobić, w języku pisma>","items":["<klucze dokumentów z listy, o które prosi urząd>"],"extra":[{"label":"<dokument spoza listy, o który prosi urząd>","statement":false}]}

Rodzaje kontroli (kind):
${kinds}

Dokumenty (items):
${items}

Zasady:
- okres = okres objęty kontrolą (np. „za 2025 rok” → 2025-01-01 do 2025-12-31); gdy pismo podaje tylko miesiące, weź pełne miesiące,
- deadline = termin przedstawienia dokumentów albo data rozpoczęcia kontroli, gdy jest w piśmie,
- items: tylko klucze z listy; dokumenty, których nie ma na liście, wpisz do "extra" (statement=true dla oświadczeń i upoważnień),
- gdy pismo nie wymienia dokumentów, zostaw "items" puste,
- nie zgaduj dat; brak = null.`
}

/** Odczyt pisma. Zwraca propozycję kontroli (rodzaj, okres, pozycje) – zawsze coś, nawet bez AI. */
export async function analyzeNotice(o: {
  companyId: string
  userId: string
  today: string
  file?: { bytes: Uint8Array; mime: string } | null
  text?: string | null
  fileName?: string | null
}): Promise<{ proposal: NoticeProposal; ai: boolean }> {
  const plain = [o.fileName, o.text].filter(Boolean).join('\n')
  const fallback = (): NoticeProposal => {
    const t = detectTemplate(plain, TEMPLATES)
    const p = parsePeriod(o.text ?? '', o.today, PERIOD_WORDS)
    return {
      kind: t?.key ?? FALLBACK_KIND,
      title: null,
      authority: null,
      from: p?.from ?? null,
      to: p?.to ?? null,
      deadline: null,
      summary: null,
      items: [],
      extra: [],
    }
  }
  const content: (
    | { type: 'text'; text: string }
    | { type: 'file'; data: Uint8Array; mediaType: string }
    | { type: 'image'; image: Uint8Array; mediaType: string }
  )[] = []
  if (o.file) {
    if (o.file.mime === 'application/pdf')
      content.push({ type: 'file', data: o.file.bytes, mediaType: 'application/pdf' })
    else if (o.file.mime.startsWith('image/'))
      content.push({ type: 'image', image: o.file.bytes, mediaType: o.file.mime })
  }
  if (o.text?.trim()) content.push({ type: 'text', text: `Treść:\n${o.text.slice(0, 30000)}` })
  if (!content.length) return { proposal: fallback(), ai: false }
  content.push({ type: 'text', text: prompt(o.today) })
  try {
    await assertAiBudget(o.companyId)
    const { text, usage } = await generateText({
      model: MODEL,
      abortSignal: AbortSignal.timeout(60_000),
      maxOutputTokens: 2_000,
      messages: [{ role: 'user', content }],
    })
    await recordAiTokens({ companyId: o.companyId, userId: o.userId, source: 'documents', model: MODEL, usage })
    const m = text.match(/\{[\s\S]*\}/)
    if (!m) return { proposal: fallback(), ai: false }
    const proposal = cleanNoticeProposal(JSON.parse(m[0]) as Record<string, unknown>, TEMPLATES, ITEMS, FALLBACK_KIND)
    // okres, którego AI nie podała, próbujemy jeszcze z tekstu
    if (!proposal.from || !proposal.to) {
      const p = parsePeriod(o.text ?? '', o.today, PERIOD_WORDS)
      if (p) Object.assign(proposal, { from: p.from, to: p.to })
    }
    return { proposal, ai: true }
  } catch (e) {
    console.error('[kontrole] odczyt pisma:', (e as Error).message)
    return { proposal: fallback(), ai: false }
  }
}
