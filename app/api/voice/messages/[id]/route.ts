import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { deleteVoice, getVoiceRow } from '@/lib/voice/store'

export const dynamic = 'force-dynamic'

/** DELETE /api/voice/messages/[id] – autor usuwa swoje nagranie (plik i transkrypcję) przed końcem okresu przechowywania. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const u = await requireUser()
  if (u.error) return u.error
  const row = await getVoiceRow(id)
  if (!row || u.user.previewBy || row.user_id !== u.user.id) return apiError(404, 'recording_not_found')
  await deleteVoice(row)
  return NextResponse.json({ ok: true })
}
