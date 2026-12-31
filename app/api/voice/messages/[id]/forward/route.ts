import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { getVoiceRow } from '@/lib/voice/store'
import { forwardVoiceToAccountant } from '@/lib/voice/forward'
import { VOICE_LOCALE } from '@/lib/voice/voice-locale'

export const dynamic = 'force-dynamic'

/** POST /api/voice/messages/[id]/forward { note? } – autor przekazuje nagranie i transkrypcję księgowej firmy. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const row = await getVoiceRow(id)
  if (!row?.company_id) return jsonError(404, 'Запис не знайдено')
  const g = await requireCompanyAccess(row.company_id, { ownOnly: true, write: false })
  if (g.error) return g.error
  const me = g.access.user
  if (me.previewBy || row.user_id !== me.id) return jsonError(404, 'Запис не знайдено')
  const b = (await request.json().catch(() => ({}))) as { note?: unknown }
  const note = typeof b.note === 'string' ? b.note.slice(0, 2000) : null
  const r = await forwardVoiceToAccountant({
    rows: [row],
    companyId: row.company_id,
    user: { id: me.id, name: me.name },
    note,
    skipWhatsAppForward: false,
  })
  if (!r.ok) {
    return jsonError(
      r.reason === 'no_recipient' ? 409 : 500,
      r.reason === 'no_recipient'
        ? 'У компанії ще немає бухгалтера чи адміністратора, якому можна передати запис.'
        : 'Не вдалося передати запис',
    )
  }
  return NextResponse.json({ ok: true, threadId: r.threadId, message: VOICE_LOCALE.texts.panelForwarded })
}
