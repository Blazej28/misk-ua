import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess, requireUser } from '@/lib/auth/company-access'
import { AiBudgetExceededError } from '@/lib/ai/budget'
import { AI_MODELS } from '@/lib/ai/models'
import { generateTextTracked } from '@/lib/ai/tracked'
import { isDemoRequest } from '@/lib/demo/guard'
import { AI_DRAFT_MODES, aiDraftPrompt, aiDraftSystem, cleanAiDraft, type AiDraftMode } from '@/lib/mail/ai-draft'
import { MT } from '@/lib/mail/texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MODEL = process.env.MAIL_AI_MODEL || AI_MODELS.fast
const cut = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '')

/**
 * POST /api/poczta/ai-draft { mode, instruction?, subject?, text?, quote?, to?, companyId? }
 * „Napisz z MiSKą” w oknie „Nowa wiadomość”: AI pisze treść z polecenia albo poprawia / skraca / zmienia ton tekstu.
 * Nic nie wysyła – tekst wraca do okna, osoba go sprawdza i wysyła sama.
 */
export async function POST(request: NextRequest) {
  const g = await requireUser()
  if (g.error) return g.error
  if (await isDemoRequest()) return jsonError(403, MT.aiDemo)
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const mode = (AI_DRAFT_MODES as readonly string[]).includes(String(b.mode)) ? (b.mode as AiDraftMode) : 'write'
  const instruction = cut(b.instruction, 800).trim()
  const text = cut(b.text, 6000)
  if (mode === 'write' && !instruction) return jsonError(400, MT.aiNoInstruction)
  if (mode !== 'write' && !text.trim()) return jsonError(400, MT.aiNoText)
  // koszt AI liczymy firmie, gdy osoba ma do niej dostęp (poczta prywatna: koszt platformy)
  let companyId: string | null = null
  if (typeof b.companyId === 'string' && b.companyId) {
    const a = await requireCompanyAccess(b.companyId, { write: false })
    if (!a.error) companyId = b.companyId
  }
  try {
    const { text: out } = await generateTextTracked(
      { source: 'mail-ai-draft', companyId, userId: g.user.id },
      {
        model: MODEL,
        abortSignal: AbortSignal.timeout(40_000),
        maxOutputTokens: 900,
        system: aiDraftSystem(g.user.name ?? ''),
        prompt: aiDraftPrompt({
          mode,
          instruction,
          subject: cut(b.subject, 300),
          text,
          quote: cut(b.quote, 4000),
          to: cut(b.to, 500),
        }),
      },
    )
    return NextResponse.json(cleanAiDraft(out), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    if (e instanceof AiBudgetExceededError) return jsonError(429, e.message)
    console.error('[poczta/ai-draft]', (e as Error).message)
    return jsonError(502, MT.aiFailed)
  }
}
