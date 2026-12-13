import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { pendingClaimsForOwner } from '@/lib/whatsapp/phone-claims'

export const dynamic = 'force-dynamic'

/** GET /api/me/phone-claims → prośby innych kont o numer WhatsApp zalogowanej osoby (czekające na decyzję). */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const claims = await pendingClaimsForOwner(u.user.id).catch(() => [])
  return NextResponse.json({ claims }, { headers: { 'Cache-Control': 'no-store' } })
}
