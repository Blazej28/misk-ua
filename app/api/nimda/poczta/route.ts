import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse, after } from 'next/server'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { guardOverview, setGlobalBlock } from '@/lib/email/inbound-guard'
import { rejectQuarantinedEmail, releaseQuarantinedEmail } from '@/lib/email/inbound'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** GET /api/nimda/poczta?days=7 → kwarantanna, historia odrzuconych maili i blokady nadawców (ochrona poczty). */
export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const days = Number(request.nextUrl.searchParams.get('days') ?? 7) || 7
  const r = await guardOverview(days)
  if ('error' in r) return NextResponse.json({ success: false, error: r.error }, { status: 500 })
  return NextResponse.json({ success: true, ...r })
}

/**
 * POST /api/nimda/poczta
 * { action: 'release', id } – „Wpuść”: mail trafia do firmy (zapis plików w tle),
 * { action: 'reject', id, block?: true } – „Odrzuć” (z blokadą nadawcy dla wszystkich firm),
 * { action: 'block' | 'unblock', sender } – blokada adresu albo domeny dla wszystkich firm.
 */
export async function POST(request: NextRequest) {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const b = (await request.json().catch(() => ({}))) as {
    action?: string
    id?: string
    sender?: string
    block?: boolean
    reason?: string
  }
  const adminId = guard.user.id
  if (b.action === 'release' && b.id) {
    const r = await releaseQuarantinedEmail(String(b.id), adminId)
    if ('error' in r) return NextResponse.json({ success: false, error: r.error }, { status: r.status })
    // Zapis plików i odczyt AI w tle, żeby panel nie czekał
    after(async () => {
      try {
        console.info('[nimda/poczta] wpuszczono', b.id, JSON.stringify(await r.deliver()))
      } catch (e) {
        console.error('[nimda/poczta] wpuszczanie:', (e as Error).message)
      }
    })
    return NextResponse.json({ success: true, company: r.company })
  }
  if (b.action === 'reject' && b.id) {
    const r = await rejectQuarantinedEmail(String(b.id), adminId)
    if ('error' in r) return NextResponse.json({ success: false, error: r.error }, { status: r.status })
    if (b.block && r.from) {
      const bl = await setGlobalBlock(r.from, true, adminId, 'Odrzucony z kwarantanny')
      if ('error' in bl) return NextResponse.json({ success: false, error: bl.error }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  }
  if ((b.action === 'block' || b.action === 'unblock') && b.sender) {
    const r = await setGlobalBlock(String(b.sender), b.action === 'block', adminId, b.reason)
    if ('error' in r) return NextResponse.json({ success: false, error: r.error }, { status: 400 })
    return NextResponse.json({ success: true, sender: r.sender })
  }
  return apiError(400, 'unknown_operation')
}
