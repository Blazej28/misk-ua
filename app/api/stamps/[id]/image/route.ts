import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { ST } from '@/lib/stamps/texts'
import { canUseStamp, downloadStampImage, loadStamp, stampAccess } from '@/lib/stamps/server'

export const dynamic = 'force-dynamic'

/** GET /api/stamps/[id]/image → PNG pieczątki: tylko dla osób, którym ją udostępniono, oraz Właściciela/Administratora. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const db = createServiceRoleClient()
  const stamp = await loadStamp(db, (await params).id)
  const notFound = () =>
    NextResponse.json({ error: ST.errNoAccess }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
  if (!stamp?.storage_path) return notFound()
  const g = await stampAccess(stamp.company_id)
  if (g.error) return g.error
  if (!g.access.canManage && !canUseStamp(stamp, g.access.user.id)) return notFound()
  const bytes = await downloadStampImage(db, stamp.storage_path)
  if (!bytes) return notFound()
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
    },
  })
}
