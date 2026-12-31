import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import { downloadVoice, getVoiceRow } from '@/lib/voice/store'
import { voiceAccess } from '@/lib/voice/forward'

export const dynamic = 'force-dynamic'

/**
 * GET /api/voice/messages/[id]/audio – odsłuch nagrania. Plik jest w prywatnym magazynie i nie ma
 * publicznego adresu: oddajemy go tylko autorowi oraz (po przekazaniu) księgowej i właścicielowi firmy.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const u = await requireUser()
  if (u.error) return u.error
  const row = await getVoiceRow(id)
  if (!row || !(await voiceAccess(row, u.user))) return jsonError(404, 'Запис не знайдено')
  const blob = await downloadVoice(row)
  if (!blob) return jsonError(410, 'Запис уже видалено (минув строк зберігання). Розшифровка доступна.')
  return new NextResponse(blob, {
    headers: {
      'Content-Type': row.mime_type || 'audio/ogg',
      'Content-Length': String(blob.size),
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
