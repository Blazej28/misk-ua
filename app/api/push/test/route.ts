import { NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import { sendPushToUser } from '@/lib/push/send'

export const dynamic = 'force-dynamic'

/** POST /api/push/test – próbne powiadomienie na wszystkie urządzenia zalogowanej osoby. */
export async function POST() {
  const g = await requireUser()
  if (g.error) return g.error
  const sent = await sendPushToUser(g.user.id, {
    title: 'MiSKa – próbne powiadomienie',
    body: 'Tak będą wyglądać nowe wiadomości. Działa! 🎉',
    url: '/settings/notifications',
    tag: 'miska-test',
    urgent: true,
  })
  if (!sent) return jsonError(404, 'Brak urządzeń z włączonymi powiadomieniami')
  return NextResponse.json({ success: true, sent })
}
