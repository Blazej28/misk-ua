import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import { suggestEventFromText } from '@/lib/gcal/extract'
import { GT } from '@/lib/gcal/texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** POST /api/kalendarz-google/z-tekstu { subject, from, text } — MiSKa czyta maila i proponuje termin do formularza (nic nie zapisuje). */
export async function POST(request: NextRequest) {
  const g = await requireUser()
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { subject?: unknown; from?: unknown; text?: unknown }
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (!text) return jsonError(400, GT.fNoDate)
  const s = await suggestEventFromText({
    subject: typeof body.subject === 'string' ? body.subject : null,
    from: typeof body.from === 'string' ? body.from : null,
    text,
  })
  return NextResponse.json({ ok: true, suggestion: s }, { headers: { 'Cache-Control': 'no-store' } })
}
