import { NextRequest, NextResponse } from 'next/server'
import { generateTextTracked } from '@/lib/ai/tracked'
import { AiBudgetExceededError } from '@/lib/ai/budget'
import { CHANNELS, isContractorKey } from '@/lib/client-comm/core'
import { commGuard } from '@/lib/client-comm/guard'
import { companyName, db, getContact } from '@/lib/client-comm/server'
import { CC_T } from '@/lib/client-comm/texts'
import { AI_MODELS } from '@/lib/ai/models'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MODEL = process.env.CLIENT_COMM_AI_MODEL || process.env.DOCUMENT_AI_MODEL || AI_MODELS.fast

/** POST – AI przygotowuje treść wiadomości do klienta (pracownik ją sprawdza i wysyła sam). */
export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}))
  const g = await commGuard(b.company_id, 'send')
  if (g.error) return g.error
  if (!isContractorKey(b.key)) return NextResponse.json({ error: CC_T.err.badKey }, { status: 400 })
  const instruction = typeof b.instruction === 'string' ? b.instruction.trim().slice(0, 800) : ''
  if (!instruction) return NextResponse.json({ error: CC_T.err.aiNoInstruction }, { status: 400 })
  const channel = CHANNELS.includes(b.channel) ? b.channel : 'whatsapp'
  const [company, contact, hist] = await Promise.all([
    companyName(g.companyId),
    getContact(g.companyId, b.key),
    db()
      .from('customer_messages')
      .select('direction, body, created_at')
      .eq('company_id', g.companyId)
      .eq('contractor_key', b.key)
      .order('created_at', { ascending: false })
      .limit(8),
  ])
  const history = (hist.data ?? [])
    .reverse()
    .map(m => `${m.direction === 'in' ? CC_T.ai.customer : CC_T.ai.company}: ${String(m.body).slice(0, 300)}`)
    .join('\n')
  try {
    // Dzienny budżet AI firmy (generateTextTracked → assertAiBudget) i zapis zużycia tokenów
    const { text } = await generateTextTracked(
      { source: 'client-comm', companyId: g.companyId, userId: g.user.id },
      {
        model: MODEL,
        abortSignal: AbortSignal.timeout(40_000),
        maxOutputTokens: 500,
        system: CC_T.ai.system(company, channel),
        prompt: CC_T.ai.prompt({
          customer: contact?.name || (typeof b.name === 'string' ? b.name : ''),
          instruction,
          history,
          draft: typeof b.draft === 'string' ? b.draft.slice(0, 1500) : '',
        }),
      },
    )
    return NextResponse.json({ text: text.trim().replace(/^["„]|["”]$/g, '') })
  } catch (e) {
    if (e instanceof AiBudgetExceededError) return NextResponse.json({ error: e.message }, { status: 429 })
    console.error('[client-comm/ai-draft]', (e as Error).message)
    return NextResponse.json({ error: CC_T.err.aiFailed }, { status: 502 })
  }
}
