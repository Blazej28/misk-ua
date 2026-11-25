import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { vapidPublicKey } from '@/lib/push/send'

export const dynamic = 'force-dynamic'

/** GET /api/push/key – publiczny klucz VAPID do zapisania przeglądarki na powiadomienia (null = wyłączone). */
export async function GET() {
  const g = await requireUser()
  if (g.error) return g.error
  return NextResponse.json({ success: true, key: vapidPublicKey() }, { headers: { 'Cache-Control': 'no-store' } })
}
